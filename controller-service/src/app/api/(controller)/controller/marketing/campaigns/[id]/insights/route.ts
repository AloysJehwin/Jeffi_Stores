import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { campaignInsights } from '@controller/lib/ecom-campaigns/insights'

export const dynamic = 'force-dynamic'

// GET ?days=30 → { insights: { totals, byChannel, bySteps, daily, reasons, brought, broughtBySteps } }.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const days = Number(req.nextUrl.searchParams.get('days')) || 30
    return NextResponse.json({ insights: await campaignInsights((await params).id, days) })
  } catch (e) {
    return failure(e, 'insights')
  }
}
