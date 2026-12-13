import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { listPackWarehouses } from '@/lib/packing/queue'

export const dynamic = 'force-dynamic'

// GET /api/admin/packing/warehouses: active warehouses for the station picker
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ warehouses: await listPackWarehouses() })
  } catch (e) {
    return packingFail(e)
  }
}
