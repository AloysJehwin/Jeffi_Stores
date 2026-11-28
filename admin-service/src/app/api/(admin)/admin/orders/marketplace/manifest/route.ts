import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { crossManifestPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** A manifest for picked ready-to-dispatch rows of one channel. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'orders:write'), 'orders:write', 'Orders')
  if (admin instanceof NextResponse) return admin
  return crossManifestPost(request, admin)
}
