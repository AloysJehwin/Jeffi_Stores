import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { generateKeywordIdeas } from '@/lib/google-ads/keywords'
import { ecomAdsClient } from '@controller/lib/marketing/google-ads/account'
import { ecomAdsError, invalid } from '@controller/lib/marketing/google-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({
  seeds: z.array(z.string().trim().max(80)).max(20).default([]),
  url: z.string().trim().url().max(1000).nullable().optional(),
  language: z.string().regex(/^languageConstants\/\d+$/).optional(),
  locations: z.array(z.string().regex(/^geoTargetConstants\/\d+$/)).max(10).optional(),
})

// Google's Keyword Planner ideas for ecom's campaigns: monthly searches, competition and bid range. Reads only.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  if (!parsed.data.seeds.length && !parsed.data.url) return NextResponse.json({ error: 'Add a keyword or a page link.' }, { status: 400 })
  try {
    const { ads } = await ecomAdsClient()
    return NextResponse.json({ ideas: await generateKeywordIdeas(ads, { ...parsed.data, pageSize: 50 }) })
  } catch (e) {
    return ecomAdsError(e)
  }
}
