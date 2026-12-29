import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { firstIssue, outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { SEEN_MIN } from '@controller/lib/outreach/mail/model'
import { OPEN_COUNTRIES, SHOP_WAYS } from '@controller/lib/outreach/shops/contact-rules'
import { SHOP_STATUSES, TRADES, type ShopTrade } from '@controller/lib/outreach/shops/model'
import { ShopMapError } from '@controller/lib/outreach/shops/open-map'
import { regionOf } from '@controller/lib/outreach/shops/regions'
import { ShopSearchError, findShops, listShops, noteSeen, setShopStatus } from '@controller/lib/outreach/shops/store'
import { queryFilters } from '@controller/lib/shared/query-filters'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
// The map may take over a minute for a large state.
export const maxDuration = 120

const Trade = z.enum(TRADES as [ShopTrade, ...ShopTrade[]])
const Region = z.string().refine(v => !!regionOf(v), 'unknown state')

const ListSchema = z.object({
  country: z.array(z.enum(OPEN_COUNTRIES as [string, ...string[]])).optional(),
  region: z.array(Region).optional(),
  trade: z.array(Trade).optional(),
  way: z.array(z.enum(SHOP_WAYS)).optional(),
  website: z.enum(['yes', 'no']).optional(),
  dropped: z.literal('true').optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(500).optional(),
})
const SearchSchema = z.object({
  region: Region,
  trades: z.array(Trade).min(1).max(TRADES.length),
  withoutWebsite: z.boolean().default(true),
})
const ChangeSchema = z.union([
  z.object({ ids: z.array(z.string().uuid()).min(1).max(500), status: z.enum(SHOP_STATUSES) }),
  z.object({ id: z.string().uuid(), seen: z.string().trim().min(SEEN_MIN).max(500) }),
])

// GET ?country&region&trade&way&website&dropped&q&page → the shops on the list, or with dropped=true those taken off it.
// country, region, trade and way take several values ("IN-TN|IN-KL").
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const parsed = ListSchema.safeParse(queryFilters(req.nextUrl.searchParams, ['country', 'region', 'trade', 'way']))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { dropped, ...filter } = parsed.data
  try {
    return NextResponse.json(await listShops({ ...filter, status: dropped ? 'dropped' : 'found' }))
  } catch (e) {
    return serverError(e)
  }
}

// POST { region, trades, withoutWebsite } → searches the open map (free) and puts the shops on the list. Contacts nobody.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = SearchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { region, ...search } = parsed.data
  try {
    return NextResponse.json(await findShops({ ...search, region: regionOf(region)!, actor: admin.label }))
  } catch (e) {
    // The page has the words for each code.
    if (e instanceof ShopMapError || e instanceof ShopSearchError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    return serverError(e)
  }
}

// PATCH { ids, status } → takes shops off the list (dropped) or puts them back (found).
// PATCH { id, seen } → what a person saw about the address on the shop's own page, where a country asks for that before a mail.
export async function PATCH(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = ChangeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const d = parsed.data
    return NextResponse.json({ changed: 'seen' in d ? Number(await noteSeen(d.id, d.seen, admin.label)) : await setShopStatus(d.ids, d.status, admin.label) })
  } catch (e) {
    return serverError(e)
  }
}
