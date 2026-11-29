import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { pickupSlotsGet } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** Easy Ship pickup windows for the order (Amazon); an empty list for other channels. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:read'), 'orders:read', 'Orders')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  return pickupSlotsGet(request, id)
}
