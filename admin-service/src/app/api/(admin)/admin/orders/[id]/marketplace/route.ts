import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { orderMarketplaceGet } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** The order's marketplace fulfilment detail (actions, documents, shipment, returns); 404 when it is not a marketplace order. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:read'), 'orders:read', 'Orders')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  return orderMarketplaceGet(id)
}
