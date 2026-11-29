import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { orderMarketplaceActionPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** One fulfilment action on the order; the channel's ${channel}_orders:write scope and plan are checked inside. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:write'), 'orders:write', 'Orders')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  return orderMarketplaceActionPost(request, id, admin)
}
