import { NextResponse } from 'next/server'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { readCapped } from '@/lib/marketplace/push-handler'
import { afterResponse } from '@/lib/shared/after-response'
import { resolveTenantFromHost, slugFromHost } from '@/lib/tenant-registry'
import { runWithTenantContext, type TenantContext } from '@/lib/tenancy/tenant-context'
import { addressValid, enquiryCreds, type EnquiryCreds } from './creds'
import { isRow, PARSERS } from './parse'
import { pushed } from './state'
import { processEnquiries, storeEnquiries } from './store'
import type { EnquirySource } from './sources'

// The addresses IndiaMART and JustDial call for each enquiry: /api/webhooks/enquiries/<source>/<secret> on the store's own
// host. Neither signs anything, so the long random part is the only proof; a wrong one is an address that isn't there. The
// enquiry is stored before the answer, a failed write asks them to send it again, and everything else comes after.

export const MAX_ENQUIRY_BYTES = 64 * 1024

type Pushing = Extract<EnquirySource, 'indiamart' | 'justdial'>
const PUSHING: readonly string[] = ['indiamart', 'justdial'] satisfies Pushing[]

const HEADERS = { 'Cache-Control': 'no-store' }
const text = (body: string, status: number) => new NextResponse(body, { status, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } })
const notHere = () => text('Not found', 404)
/** What each of them takes for "received". */
const received = (source: Pushing) => (source === 'justdial' ? text('RECEIVED', 200) : NextResponse.json({ code: 200, status: 'SUCCESS' }, { headers: HEADERS }))

/** The body's fields: JSON, a form, or none. Undefined when it is something else. */
async function bodyOf(raw: string, contentType: string): Promise<unknown> {
  if (!raw.trim()) return {}
  if (/multipart\/form-data/i.test(contentType)) {
    const form = await new Response(raw, { headers: { 'Content-Type': contentType } }).formData().catch(() => null)
    return form ? Object.fromEntries([...form].filter(([, v]) => typeof v === 'string')) : undefined
  }
  try {
    return JSON.parse(raw)
  } catch {
    return /form-urlencoded/i.test(contentType) || /^[\w.-]+=/.test(raw) ? Object.fromEntries(new URLSearchParams(raw)) : undefined
  }
}

const NAMES_A_BUYER = /^(?:unique_query_id|leadid|rfi_id|(?:sender_)?(?:name|mobile|phone|email))$/i
const isEnquiry = (row: Record<string, unknown>) => Object.entries(row).some(([k, v]) => NAMES_A_BUYER.test(k) && v != null && String(v).trim() !== '')

/** IndiaMART sends one enquiry under RESPONSE, JustDial its fields in the address or the body. */
function rowsOf(source: Pushing, query: Record<string, string>, body: unknown): Record<string, unknown>[] {
  const inner = source === 'indiamart' && isRow(body) && body.RESPONSE !== undefined ? body.RESPONSE : body
  const list = Array.isArray(inner) ? inner.filter(isRow) : [{ ...query, ...(isRow(inner) ? inner : {}) }]
  return list.filter(isEnquiry)
}

async function forStore(source: Pushing, secret: string, request: Request, tenantId: string): Promise<Response> {
  let creds: EnquiryCreds | null
  try {
    creds = await enquiryCreds(source, tenantId)
  } catch {
    return text('Try again', 503)
  }
  if (!addressValid(secret, creds)) return notHere()

  const raw = await readCapped(request, MAX_ENQUIRY_BYTES)
  if (raw == null) return text('Too large', 413)
  const body = await bodyOf(raw, request.headers.get('content-type') ?? '')
  if (body === undefined) return text('Not readable', 400)
  const rows = rowsOf(source, Object.fromEntries(new URL(request.url).searchParams), body)
  // Somebody opened the address, or a test without an enquiry in it.
  if (!rows.length) return received(source)

  let added: string[]
  try {
    added = await storeEnquiries(source, rows.map(r => PARSERS[source](r)), 'push')
    await pushed(source)
  } catch (err) {
    // Without the statement's detail: it would carry the buyer into the log.
    console.error(`[enquiries] ${source}: not stored`, (err as { code?: string })?.code ?? (err as Error)?.name)
    return text('Try again', 503)
  }
  await afterResponse(() => processEnquiries(added).catch(err => console.error(`[enquiries] ${source}: not matched yet`, (err as Error)?.name)))
  return received(source)
}

export async function receiveEnquiry(source: string, secret: string, request: Request): Promise<Response> {
  if (!PUSHING.includes(source)) return notHere()
  const from = source as Pushing
  const host = request.headers.get('host') || new URL(request.url).host
  let tenant: TenantContext | null
  try {
    tenant = await resolveTenantFromHost(host)
  } catch {
    return text('Try again', 503)
  }
  if (tenant) {
    const store = tenant
    return runWithTenantContext(store, () => forStore(from, secret, request, store.tenantId))
  }
  // A store's host that resolves to nothing must not fall through to the flagship.
  const parsed = slugFromHost(host)
  if (parsed.slug || parsed.isCustomDomain) return notHere()
  return forStore(from, secret, request, PLATFORM_TENANT_ID)
}
