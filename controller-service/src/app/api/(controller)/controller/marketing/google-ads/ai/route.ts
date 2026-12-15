import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { parseRange } from '@/lib/google-ads/report'
import { AiRequestSchema, ecomAdCopy, ecomBudgetAi, ecomInsightsAi, ecomKeywordsAi, ecomThemesAi } from '@controller/lib/marketing/google-ads/ai'
import { loadEcomReport, type EcomOverview } from '@controller/lib/marketing/google-ads/report'
import type { LiveCampaign, LiveSearchTerm } from '@/lib/google-ads/live-report'
import { ecomAdsError, invalid } from '@controller/lib/marketing/google-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

// AI help for ecom's campaigns, through the AI gateway: ad copy, keywords and negatives, Performance Max search themes,
// a daily budget suggestion, and insights on the last 30 days of the live report.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const parsed = AiRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  const b = parsed.data
  try {
    switch (b.task) {
      case 'copy':
        return NextResponse.json(await ecomAdCopy(b.kind, b.context))
      case 'keywords':
        return NextResponse.json(await ecomKeywordsAi(b.theme, b.existing))
      case 'themes':
        return NextResponse.json(await ecomThemesAi(b.theme))
      case 'budget':
        return NextResponse.json(await ecomBudgetAi(b))
      case 'insights': {
        const range = parseRange(null, null)
        const [overview, campaigns, keywords] = await Promise.all([
          loadEcomReport('overview', range) as Promise<EcomOverview>,
          loadEcomReport('campaigns', range) as Promise<LiveCampaign[]>,
          loadEcomReport('keywords', range) as Promise<{ searchTerms: LiveSearchTerm[] }>,
        ])
        return NextResponse.json(
          await ecomInsightsAi({
            kpis: { ...overview.kpis, signups: overview.signups },
            previousKpis: { ...overview.previousKpis, signups: overview.previousSignups },
            costPerSignup: overview.costPerSignup,
            campaigns: campaigns.map(c => ({ name: c.name, status: c.status, cost: c.cost, clicks: c.clicks, conversions: c.conversions, budget: c.budget })),
            searchTerms: keywords.searchTerms.map(t => ({ term: t.term, cost: t.cost, clicks: t.clicks, conversions: t.conversions })),
          })
        )
      }
    }
  } catch (e) {
    if (e instanceof Error && /AI (reply|did not)/.test(e.message)) return NextResponse.json({ error: e.message }, { status: 502 })
    return ecomAdsError(e)
  }
}
