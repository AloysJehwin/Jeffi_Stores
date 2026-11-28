import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { orderMarketplaceDocumentGet } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** ?kind=label|invoice|manifest: the PDF for the order's marketplace shipment, or a JSON error. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:read'), 'orders:read', 'Orders')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  return orderMarketplaceDocumentGet(request, id)
}
