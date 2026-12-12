import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { holdList } from '@/lib/packing/holds'

export const dynamic = 'force-dynamic'

// GET /api/admin/packing/holds?warehouseId=
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ rows: await holdList(request.nextUrl.searchParams.get('warehouseId')) })
  } catch (e) {
    return packingFail(e)
  }
}
