import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { disconnectSource, newAddress, saveSource, sourceStatus, testSource } from '@/lib/enquiries/connection'
import { isEnquirySource, sourceName } from '@/lib/enquiries/sources'
import { adminApi } from '@/lib/i18n/api-text'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'
// A new key is tried at once, and the site may take its time.
export const maxDuration = 120

type Ctx = { params: Promise<{ source: string }> }

const notFound = async () => NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })

const Fields = z.object({ fields: z.record(z.string().max(40), z.string().max(500)).default({}) })

/** Saves the store's own key, makes the address the site calls, and tries a new key at once. */
export async function PUT(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const { source } = await params
  if (!isEnquirySource(source)) return notFound()
  const parsed = parseBody(Fields, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const saved = await saveSource(source, parsed.data.fields)
  if (!saved.ok) return NextResponse.json({ error: await adminApi('enquiryKeysMissing', { source: sourceName(source) }), missing: saved.missing }, { status: 400 })
  await logAdminAudit({
    adminId: admin.adminId,
    action: saved.created ? 'create' : 'update',
    entityType: 'enquiry_source',
    entityId: source,
    summary: `${saved.created ? 'Connected' : 'Changed the connection to'} ${sourceName(source)}`,
    request,
  })
  return NextResponse.json({ status: await sourceStatus(source, true), test: saved.test })
}

const Action = z.discriminatedUnion('action', [z.object({ action: z.literal('test') }), z.object({ action: z.literal('new-address'), keepOld: z.boolean().default(true) })])

/** Asks the site now, or makes a new address. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const { source } = await params
  if (!isEnquirySource(source)) return notFound()
  const parsed = parseBody(Action, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  if (parsed.data.action === 'test') {
    const test = await testSource(source)
    if (!test) return NextResponse.json({ error: await adminApi('enquirySourceNoKey', { source: sourceName(source) }) }, { status: 409 })
    return NextResponse.json({ status: await sourceStatus(source, true), test })
  }
  if (!(await newAddress(source, parsed.data.keepOld))) return NextResponse.json({ error: await adminApi('enquirySourceNotConnected', { source: sourceName(source) }) }, { status: 409 })
  await logAdminAudit({
    adminId: admin.adminId,
    action: 'update',
    entityType: 'enquiry_source',
    entityId: source,
    summary: `Made a new address for ${sourceName(source)}${parsed.data.keepOld ? '' : ' and stopped the old one'}`,
    request,
  })
  return NextResponse.json({ status: await sourceStatus(source, true), test: null })
}

/** The key and the address stop counting; enquiries that came in stay. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const { source } = await params
  if (!isEnquirySource(source)) return notFound()
  await disconnectSource(source)
  await logAdminAudit({ adminId: admin.adminId, action: 'delete', entityType: 'enquiry_source', entityId: source, summary: `Disconnected ${sourceName(source)}`, request })
  return NextResponse.json({ status: await sourceStatus(source, true), test: null })
}
