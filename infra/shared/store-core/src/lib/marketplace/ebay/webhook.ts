import { NextResponse } from 'next/server'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { resolveTenantFromHost, slugFromHost } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { resolveMarketplaceCreds, type MarketplaceCreds } from '@/lib/integrations/resolve'
import { processEvents, recordEvents } from '../ingest'
import { PUSH_PROCESS_BUDGET_MS, readCapped } from '../push-handler'
import { answerChallenge } from './connect'
import { ebayKitAdapter } from './kit'

// The store's eBay address (account deletions, order notices) on its own host. GET is eBay's challenge, worked out with
// the store's verification token; POST is a notice, kept only when eBay's signature over the body checks out. Notices
// carry ids only: the order or the buyer's reference, never the name.

const MAX_NOTICE_BYTES = 64 * 1024
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** The address eBay was given: https, the request's own host and path. */
const publicUrl = (request: Request) => {
  const url = new URL(request.url)
  return new URL(`${url.pathname}${url.search}`, `https://${request.headers.get('host') || url.host}`)
}

async function forStore(request: Request, fn: (creds: MarketplaceCreds) => Promise<Response>): Promise<Response> {
  const host = request.headers.get('host') || new URL(request.url).host
  const run = async (tenantId: string) => {
    let creds: MarketplaceCreds | null
    try {
      creds = await resolveMarketplaceCreds('ebay', tenantId)
    } catch {
      return json({ error: 'retry' }, 503)
    }
    if (!creds) return json({ error: 'Not found' }, 404)
    return fn(creds)
  }
  let tenant
  try {
    tenant = await resolveTenantFromHost(host)
  } catch {
    return json({ error: 'retry' }, 503)
  }
  if (!tenant) {
    const parsed = slugFromHost(host)
    if (parsed.slug || parsed.isCustomDomain) return json({ error: 'Unknown store' }, 404)
    return run(PLATFORM_TENANT_ID)
  }
  const store = tenant
  return runWithTenantContext(store, () => run(store.tenantId))
}

export function ebayChallenge(request: Request): Promise<Response> {
  return forStore(request, async creds => {
    const r = answerChallenge(creds, publicUrl(request))
    return json(r.body, r.status)
  })
}

export async function ebayNotice(request: Request): Promise<Response> {
  const raw = await readCapped(request, MAX_NOTICE_BYTES)
  if (raw == null) return json({ error: 'Payload too large' }, 413)
  return forStore(request, async creds => {
    const adapter = ebayKitAdapter(creds)
    let ok = false
    try {
      ok = await adapter.verifyNotice(raw, request.headers.get('x-ebay-signature'))
    } catch {
      // eBay's key could not be fetched: a retry may work.
      return json({ error: 'retry' }, 503)
    }
    if (!ok) return json({ error: 'Invalid signature' }, 412)
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      return json({ error: 'Invalid JSON' }, 400)
    }
    const events = adapter.parsePush(body, request.headers)
    if (!events.length) return new Response(null, { status: 204 })
    let ids: string[]
    try {
      ids = (await recordEvents('ebay', events, 'push')).ids
    } catch (err) {
      console.error('[webhook:ebay] could not record events', err instanceof Error ? err.message : 'error')
      return json({ error: 'retry' }, 503)
    }
    await processEvents(ids, PUSH_PROCESS_BUDGET_MS).catch(() => null)
    return new Response(null, { status: 204 })
  })
}
