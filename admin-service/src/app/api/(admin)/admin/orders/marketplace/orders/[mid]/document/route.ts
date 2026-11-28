import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { queueDocumentGet } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** ?kind=label|invoice|manifest for a queue row (marketplace_orders.id). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ mid: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:read'), 'orders:read', 'Orders')
  if (admin instanceof NextResponse) return admin
  const { mid } = await params
  return queueDocumentGet(request, mid)
}
