import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { listEcomMetaChanges } from '@controller/lib/marketing/meta-ads/change-log'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Every change sent (or only validated) for ecom's Meta ad account, newest first.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const limit = Number(request.nextUrl.searchParams.get('limit') ?? 100)
  return NextResponse.json({ rows: await listEcomMetaChanges(Number.isFinite(limit) ? limit : 100) })
}
