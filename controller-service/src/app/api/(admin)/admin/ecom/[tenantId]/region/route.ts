import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { hasScope, isPlatformAdmin } from '@/lib/auth/scopes'
import { controllerApi } from '@/lib/i18n/api-text'
import { regionStatus, resyncStoreRegion, setStoreRegion, type RegionResult } from '@controller/lib/region/set-store-region'

export const dynamic = 'force-dynamic'

// A store's country, currency, time zone, tax regime and financial year: the tenants row is the master copy and
// the store's site_settings follow it. Currency and country lock after the store's first money row.
const Region = z
  .object({
    country: z.string().trim().length(2).optional(),
    currency: z.string().trim().length(3).optional(),
    timeZone: z.string().trim().min(1).max(64).optional(),
    taxRegime: z.enum(['in_gst', 'simple', 'none']).optional(),
    fyStartMonth: z.number().int().min(1).max(12).optional(),
  })
  .strict()
const Body = z.union([z.object({ action: z.literal('resync') }).strict(), z.object({ region: Region }).strict()])

export async function GET(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const status = await regionStatus((await params).tenantId)
  if (!status) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  return NextResponse.json(status)
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role) || !hasScope(admin.role, admin.scopes, 'ecom_customers:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: await controllerApi('invalidBody'), code: 'invalid' }, { status: 400 })

  const { tenantId } = await params
  const actor = { id: admin.controller?.userId ?? null, email: admin.controller?.email ?? admin.email ?? null, request }
  let r: RegionResult
  try {
    r = 'action' in parsed.data ? await resyncStoreRegion(tenantId, actor) : await setStoreRegion(tenantId, parsed.data.region, actor)
  } catch (err) {
    console.error('[admin/ecom/region] failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: await controllerApi('internalServerError'), code: 'failed' }, { status: 500 })
  }
  if (r.ok) return NextResponse.json(r)
  // A country held by the workspace's billing names what holds it: its subscription, or money in its own currency's wallet.
  const held = r.code === 'billing' ? (r.reason === 'wallet' ? 'regionWalletHeld' : 'regionSubscribed') : null
  const key = r.status === 404 ? 'tenantNotFound' : r.status === 400 ? 'invalidBody' : (held ?? 'notAllowed')
  return NextResponse.json({ error: await controllerApi(key), code: r.code, field: r.field, tables: r.tables, reason: r.reason }, { status: r.status })
}
