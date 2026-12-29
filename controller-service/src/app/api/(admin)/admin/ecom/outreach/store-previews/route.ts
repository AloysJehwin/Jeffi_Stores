import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { firstIssue, outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { TRADES, type ShopTrade } from '@controller/lib/outreach/shops/model'
import { SIGNUP_ALLOWLIST } from '@controller/lib/region/signup-countries'
import { queryFilters } from '@controller/lib/shared/query-filters'
import { ecomOrigin } from '@controller/lib/social/ecom-services'
import { productLines } from '@controller/lib/store-preview/catalog'
import { PREVIEW_STATES, previewPath, type MadePreview, type PreviewLink, type PreviewList } from '@controller/lib/store-preview/model'
import { FROM_SHOP_LIST } from '@controller/lib/store-preview/refusal'
import { PreviewError, deletePreviews, listPreviews, makePreview } from '@controller/lib/store-preview/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Trade = z.enum(TRADES as [ShopTrade, ...ShopTrade[]])

const ListSchema = z.object({
  state: z.array(z.enum(PREVIEW_STATES)).optional(),
  trade: z.array(Trade).optional(),
  country: z.array(z.enum(SIGNUP_ALLOWLIST as [string, ...string[]])).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
})
const MakeSchema = z.object({
  name: z.string().max(200),
  trade: Trade,
  country: z.string().length(2),
  city: z.string().max(80).nullish(),
  language: z.string().max(10).nullish(),
  colours: z.string().max(200).nullish(),
  /** As typed, one product a line: "Cotton saree, 899". */
  products: z.string().max(6000).nullish(),
  /** A shop of the list, by its id there. */
  shop: z.string().uuid().nullish(),
})
const DeleteSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) })

const addressOf = (token: string) => `${ecomOrigin()}${previewPath(token)}`

// GET ?state&trade&country&q&page → the previews, newest first. state, trade and country take several values ("made|opened").
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const parsed = ListSchema.safeParse(queryFilters(req.nextUrl.searchParams, ['state', 'trade', 'country']))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const list = await listPreviews(parsed.data)
    const answer: PreviewList<PreviewLink> = { ...list, rows: list.rows.map(r => ({ ...r, url: addressOf(r.token) })) }
    return NextResponse.json(answer)
  } catch (e) {
    return serverError(e)
  }
}

// POST { name, trade, country, … } → makes a preview and answers its address. Free, and contacts nobody.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = MakeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { products, shop, ...input } = parsed.data
  try {
    const { id, token, filling, expiresAt } = await makePreview(
      { ...input, products: productLines(products ?? ''), ...(shop && { source: FROM_SHOP_LIST, sourceRef: shop }) },
      admin.label
    )
    const answer: MadePreview = { id, url: addressOf(token), filling, expiresAt }
    return NextResponse.json(answer, { status: 201 })
  } catch (e) {
    // The page has the words for each code.
    if (e instanceof PreviewError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    return serverError(e)
  }
}

// DELETE { ids } → takes previews back. No opt-out: the shop may get another.
export async function DELETE(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = DeleteSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ deleted: await deletePreviews(parsed.data.ids) })
  } catch (e) {
    return serverError(e)
  }
}
