import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { barcodeFail, readBody, UUID } from '@/lib/gtin-sync/http'
import { decidePrefix } from '@/lib/gtin-sync/prefixes'

export const dynamic = 'force-dynamic'

/** The store's decision on a brand's code prefix ({ brandId, prefix, status: 'trusted' | 'rejected' }). Nothing is back-filled: the next apply run saves the EANs. */
export async function PUT(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'products:write'), 'products:write', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  const b = await readBody(request)
  if (typeof b.brandId !== 'string' || !UUID.test(b.brandId)) return NextResponse.json({ error: 'brandId is not valid' }, { status: 400 })
  if (typeof b.prefix !== 'string' || !/^\d{7}$/.test(b.prefix)) return NextResponse.json({ error: 'prefix must be 7 digits' }, { status: 400 })
  if (b.status !== 'trusted' && b.status !== 'rejected') return NextResponse.json({ error: 'status must be trusted or rejected' }, { status: 400 })
  try {
    await decidePrefix(b.brandId, b.prefix, b.status, admin.email ?? null)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return barcodeFail(e)
  }
}
