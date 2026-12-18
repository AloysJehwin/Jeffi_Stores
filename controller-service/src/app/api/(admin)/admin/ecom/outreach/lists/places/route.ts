import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { loadUsdInr } from '@/lib/billing/fx'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { getProgram } from '@controller/lib/outreach/programs/_registry'
import { PlacesError, placesProvider } from '@controller/lib/outreach/places/client'
import { previewSearch } from '@controller/lib/outreach/places/leads'
import {
  PLACES_CACHE_DAYS, PLACES_MAX_RESULTS, PLACES_PAGE_SIZE, PLACES_PREVIEW_HOURS, PLACES_PRICE_PER_1000_USD, type PlacesSettings,
} from '@controller/lib/outreach/places/model'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const DEFAULT_PROGRAM = 'showcase-offer'
// Words, not links or markup: this text goes to Google as the search.
const Words = z.string().trim().min(2).max(80).regex(/^[^<>{}\\]*$/, 'letters, numbers and punctuation only').refine(v => !/https?:\/\//i.test(v), 'no links')

const SearchSchema = z.object({
  program: z.string().default(DEFAULT_PROGRAM),
  query: Words,
  area: Words,
  maxResults: z.number().int().min(1).max(PLACES_MAX_RESULTS),
})

// GET → what the panel needs to show the cost before a search (never the key).
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    const [provider, fx] = await Promise.all([placesProvider(), loadUsdInr()])
    const settings: PlacesSettings = {
      enabled: provider.enabled,
      configured: !!provider.key,
      env: provider.env,
      usdInr: fx.rate,
      pricePer1000Usd: PLACES_PRICE_PER_1000_USD,
      maxResults: PLACES_MAX_RESULTS,
      pageSize: PLACES_PAGE_SIZE,
      cacheDays: PLACES_CACHE_DAYS,
      previewHours: PLACES_PREVIEW_HOURS,
    }
    return NextResponse.json(settings)
  } catch (e) {
    return serverError(e)
  }
}

// POST { query, area, maxResults } → runs one billed Places Text Search and returns the preview. Adds nothing.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = SearchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  if (!getProgram(parsed.data.program)) return NextResponse.json({ error: await controllerApi('unknownProgram') }, { status: 404 })
  try {
    return NextResponse.json(await previewSearch({ ...parsed.data, actor: admin }))
  } catch (e) {
    if (e instanceof PlacesError) return NextResponse.json({ error: e.message }, { status: e.status })
    return serverError(e)
  }
}
