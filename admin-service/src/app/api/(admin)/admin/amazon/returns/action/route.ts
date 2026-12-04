import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { returnsActionPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'amazon_orders:write'), 'amazon_orders:write', 'Amazon orders')
  if (admin instanceof NextResponse) return admin
  return returnsActionPost(request, 'amazon', admin)
}
