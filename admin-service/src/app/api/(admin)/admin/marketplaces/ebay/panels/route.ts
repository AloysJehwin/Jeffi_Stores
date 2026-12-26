import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { ebayKitAdapter } from '@/lib/marketplace/ebay/kit'
import { siteById } from '@/lib/marketplace/ebay/config'
import { CANCEL_REASONS, WITHHOLD_REASONS } from '@/lib/marketplace/ebay/after-sale'
import { setTypedPrice } from '@/lib/marketplace/ebay/store'
import { cancellableOrders, listingPrices, openReturns, refundQuestion, saveSiteSettings, sellingLimitView, sendRefund, siteSettings } from '@/lib/marketplace/ebay/console'

export const dynamic = 'force-dynamic'

// The eBay panels: GET ?view=settings | prices&site= | limit | returns | orders | refund&returnId= reads; POST changes a site's rule and
// typed rate or a typed price (ebay:write), sends a refund staff confirmed or cancels an order with a reason (ebay_orders:write).

async function app() {
  const creds = await resolveMarketplaceCreds('ebay').catch(() => null)
  return creds ? { creds, adapter: ebayKitAdapter(creds), currency: (await getStoreRegion()).currency } : null
}

const failed = (e: unknown, status = 502) => NextResponse.json({ error: e instanceof Error ? e.message : 'eBay could not be reached.' }, { status })
const Pct = z.coerce.number().min(0).max(100).optional()

export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'ebay:read'), 'ebay:read', 'eBay')
  if (admin instanceof NextResponse) return admin
  const a = await app()
  if (!a) return NextResponse.json({ error: 'Connect eBay first.' }, { status: 409 })
  const q = request.nextUrl.searchParams
  try {
    switch (q.get('view')) {
      case 'settings':
        return NextResponse.json({ storeCurrency: a.currency, sites: await siteSettings(a.creds, a.currency) })
      case 'prices': {
        const site = q.get('site') ?? ''
        if (!siteById(site)) return NextResponse.json({ error: 'Unknown eBay site.' }, { status: 400 })
        return NextResponse.json(await listingPrices(a.creds, site, a.currency))
      }
      case 'returns':
        return NextResponse.json({ rows: await openReturns() })
      case 'orders':
        return NextResponse.json({ rows: await cancellableOrders() })
      case 'limit':
        return NextResponse.json(await sellingLimitView(a.adapter))
      case 'refund': {
        const returnId = q.get('returnId')?.trim() ?? ''
        const pct = Pct.safeParse(q.get('withhold') ?? undefined)
        if (!/^[\w-]{1,40}$/.test(returnId) || !pct.success) return NextResponse.json({ error: 'Name the return.' }, { status: 400 })
        const { quote, store } = await refundQuestion(a.adapter, a.creds, returnId, a.currency, { withholdPercent: pct.data, keepShipping: q.get('keepShipping') === '1' })
        return NextResponse.json({ quote, store })
      }
      default:
        return NextResponse.json({ error: 'Unknown view.' }, { status: 400 })
    }
  } catch (e) {
    return failed(e)
  }
}

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('site'), site: z.string(), percent: z.number(), ending: z.string(), typedRate: z.number().positive().nullable().optional() }),
  z.object({ action: z.literal('price'), site: z.string(), ourSku: z.string().min(1).max(200), price: z.number().positive().max(10_000_000).nullable() }),
  z.object({
    action: z.literal('refund'),
    returnId: z.string().regex(/^[\w-]{1,40}$/),
    confirmedAmount: z.number().nonnegative(),
    withholdPercent: z.number().min(0).max(100).optional(),
    reason: z.enum(WITHHOLD_REASONS).optional(),
    keepShipping: z.boolean().optional(),
  }),
  z.object({ action: z.literal('cancel'), externalOrderId: z.string().min(1).max(100), reason: z.enum(CANCEL_REASONS) }),
])

export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'ebay:write'), 'ebay:write', 'eBay')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Check the values and try again.' }, { status: 400 })
  const a = await app()
  if (!a) return NextResponse.json({ error: 'Connect eBay first.' }, { status: 409 })
  const b = parsed.data
  // Money and orders need the right to act on orders, as on every other channel.
  if (b.action === 'refund' || b.action === 'cancel') {
    const may = await withPlan(await requireAdminScope(request, 'ebay_orders:write'), 'ebay_orders:write', 'eBay')
    if (may instanceof NextResponse) return may
  }
  try {
    if (b.action === 'site') {
      try {
        await saveSiteSettings(a.creds, b, a.currency)
      } catch (e) {
        return failed(e, 400)
      }
      return NextResponse.json({ ok: true })
    }
    if (b.action === 'price') {
      if (!siteById(b.site)) return NextResponse.json({ error: 'Unknown eBay site.' }, { status: 400 })
      if (!(await setTypedPrice(b.ourSku, b.site, b.price))) return NextResponse.json({ error: 'That option is not on this eBay site.' }, { status: 404 })
      return NextResponse.json({ ok: true })
    }
    if (b.action === 'refund') return NextResponse.json({ ok: true, quote: await sendRefund(a.adapter, a.creds, b, a.currency) })
    const r = await a.adapter.orderAction!({ externalOrderId: b.externalOrderId, action: 'cancel', reason: b.reason })
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.message }, { status: 400 })
  } catch (e) {
    return failed(e)
  }
}
