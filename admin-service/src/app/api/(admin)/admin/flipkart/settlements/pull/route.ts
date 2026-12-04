import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { settlementsPullPost } from '@/lib/marketplace/flipkart-reports'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Collects the Flipkart settlement report asked for earlier, else asks for a new one. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'flipkart:write'), 'flipkart:write', 'Flipkart')
  if (admin instanceof NextResponse) return admin
  return settlementsPullPost(admin)
}
