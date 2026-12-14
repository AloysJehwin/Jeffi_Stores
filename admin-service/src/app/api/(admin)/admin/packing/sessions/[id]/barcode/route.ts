import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { barcodeFail, readBody, UUID } from '@/lib/gtin-sync/http'
import { saveScannedBarcode } from '@/lib/gtin-sync/scan'

export const dynamic = 'force-dynamic'

/** { code, itemId }: a valid GTIN scanned at the bench that matched nothing is saved to the open line's unit (source scan). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const b = await readBody(request)
  if (!UUID.test(id) || typeof b.itemId !== 'string' || !UUID.test(b.itemId) || typeof b.code !== 'string') return NextResponse.json({ error: 'code and itemId are required' }, { status: 400 })
  try {
    const saved = await saveScannedBarcode(id, b.itemId, b.code, admin.email ?? null)
    await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'product', entityId: saved.unitId, summary: `Barcode saved from a packing scan (${saved.level})`, request })
    return NextResponse.json({ ok: true, ...saved })
  } catch (e) {
    return barcodeFail(e)
  }
}
