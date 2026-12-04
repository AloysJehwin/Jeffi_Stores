import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { ajioStockFile } from '@/lib/marketplace/ajio-stock-route'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** The inventory file downloaded from AJIO: preview its columns, `fill=1` returns it filled. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'ajio:write'), 'ajio:write', 'AJIO')
  if (admin instanceof NextResponse) return admin
  return ajioStockFile(request)
}
