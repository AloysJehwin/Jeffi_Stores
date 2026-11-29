import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { ordersActionPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** One action over many queue rows of any channel; each row's channel scope is checked inside. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:write'), 'orders:write', 'Orders')
  if (admin instanceof NextResponse) return admin
  return ordersActionPost(request, null, admin)
}
