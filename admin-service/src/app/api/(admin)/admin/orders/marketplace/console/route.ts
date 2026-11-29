import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { crossConsoleGet } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** ?view=orders&bucket=&q=&channel=all|<channel>: the cross-channel queue with channelCounts and each channel's mode. */
export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:read'), 'orders:read', 'Orders')
  if (admin instanceof NextResponse) return admin
  return crossConsoleGet(request)
}
