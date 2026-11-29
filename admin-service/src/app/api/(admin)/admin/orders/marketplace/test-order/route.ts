import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { testOrderPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** { channel, logistics? }: a fake order through the normal ingest; refused for live channels. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:write'), 'orders:write', 'Orders')
  if (admin instanceof NextResponse) return admin
  return testOrderPost(request, admin)
}
