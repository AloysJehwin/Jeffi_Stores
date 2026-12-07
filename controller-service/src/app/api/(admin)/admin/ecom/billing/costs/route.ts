import { NextRequest, NextResponse } from 'next/server'
import { usdInr } from '@jeffi/pricing'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { loadUsdInr } from '@/lib/billing/fx'
import { isDate } from '@/lib/overview/period'
import { controlPlanePool } from '@/lib/tenant-registry'
import { ManualBill, addManualBill, deleteManualBill, listManualBills } from '@controller/lib/costs/manual'
import { billSources } from '@controller/lib/costs/sources'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Billing → Profitability → Bills: each bill source's set-up state and last sync (GET), and bills entered by hand
// (POST records one, DELETE ?id removes one). Platform admin only; writes need ecom_billing:write.

function platformAdmin(admin: Awaited<ReturnType<typeof requireAdminScope>>) {
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return admin
}

export async function GET(req: NextRequest) {
  const admin = platformAdmin(await requireAdminScope(req, 'ecom_billing:read'))
  if (admin instanceof NextResponse) return admin
  const from = req.nextUrl.searchParams.get('from')
  const to = req.nextUrl.searchParams.get('to')
  const range = isDate(from) && isDate(to) && from <= to ? { from, to } : undefined
  const pool = controlPlanePool()
  const [sources, bills] = await Promise.all([billSources(pool), listManualBills(pool, range)])
  return NextResponse.json({ sources, bills })
}

export async function POST(req: NextRequest) {
  const admin = platformAdmin(await requireAdminScope(req, 'ecom_billing:write'))
  if (admin instanceof NextResponse) return admin
  const parsed = ManualBill.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid bill' }, { status: 400 })
  const rate = await loadUsdInr().then(f => f.rate, () => usdInr())
  try {
    const { id } = await addManualBill(controlPlanePool(), parsed.data, admin.email || null, rate)
    return NextResponse.json({ id }, { status: 201 })
  } catch (err: any) {
    if (err?.code === '23503') return NextResponse.json({ error: 'That store no longer exists' }, { status: 400 })
    throw err
  }
}

export async function DELETE(req: NextRequest) {
  const admin = platformAdmin(await requireAdminScope(req, 'ecom_billing:write'))
  if (admin instanceof NextResponse) return admin
  const id = req.nextUrl.searchParams.get('id') || ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return NextResponse.json({ error: await controllerApi('idIsRequired') }, { status: 400 })
  const ok = await deleteManualBill(controlPlanePool(), id)
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'No such bill' }, { status: 404 })
}
