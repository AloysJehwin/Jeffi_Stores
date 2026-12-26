import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import { saveMarketplaceCreds } from '@/lib/integrations/resolve'
import { queryMany } from '@/lib/shared/db'
import { loadSellableUnits } from '../catalog-load'
import type { EbayAdapter } from './adapter'
import { CANCEL_REASONS, quoteRefund, type CancelReason } from './after-sale'
import { parseSites, siteById } from './config'
import { limitLeft } from './limits'
import { readEbayOrder } from './orders'
import { parsePriceRules, sitePrice, type PriceEnding, type SitePriceRule } from './pricing'
import { ebayRateSource, parseTypedRates, type TypedRate } from './rates'
import { listedTotals, offeredProductIds, skuRows, typedPrices } from './store'

// What the eBay panels of the console read and change: each site's price rule and typed rate, the price per option
// and site, the selling limit, the refund question and cancelling with a reason.

export interface SiteSettings {
  site: string
  name: string
  currency: string
  rule: SitePriceRule
  /** Typed by staff; used where there is no daily rate. */
  typedRate: TypedRate | null
  /** Store currency for one unit of the site's, as prices use it today; null when there is none. */
  rate: number | null
}

export async function siteSettings(creds: MarketplaceCreds, storeCurrency: string): Promise<SiteSettings[]> {
  const rules = parsePriceRules(creds.fields.price_rules)
  const typed = parseTypedRates(creds.fields.typed_rates)
  const rate = ebayRateSource(creds.fields)
  return Promise.all(
    parseSites(creds.fields.sites).map(async s => ({
      site: s.id,
      name: s.name,
      currency: s.currency,
      rule: rules[s.id] ?? { percent: 0, ending: 'none' as PriceEnding },
      typedRate: typed[s.currency] ?? null,
      rate: s.currency === storeCurrency ? 1 : await rate(s.currency, storeCurrency).catch(() => null),
    }))
  )
}

const ENDINGS: PriceEnding[] = ['.00', '.95', '.99', 'none']

/** One site's rule and, for a currency other than the store's, the rate typed for it (null clears it). */
export async function saveSiteSettings(
  creds: MarketplaceCreds,
  input: { site: string; percent: number; ending: string; typedRate?: number | null },
  storeCurrency: string,
  today = new Date().toISOString().slice(0, 10)
): Promise<void> {
  const site = siteById(input.site)
  if (!site || !parseSites(creds.fields.sites).some(s => s.id === site.id)) throw new Error('That eBay site is not ticked in the settings.')
  if (!ENDINGS.includes(input.ending as PriceEnding)) throw new Error('Choose how prices end.')
  if (!Number.isFinite(input.percent) || input.percent < -50 || input.percent > 200) throw new Error('The percentage goes from -50 to 200.')
  const rules = { ...parsePriceRules(creds.fields.price_rules), [site.id]: { percent: Math.round(input.percent * 100) / 100, ending: input.ending as PriceEnding } }
  const typed = parseTypedRates(creds.fields.typed_rates)
  if (input.typedRate !== undefined && site.currency !== storeCurrency) {
    if (input.typedRate == null) delete typed[site.currency]
    else if (input.typedRate > 0 && input.typedRate < 1_000_000) {
      // The day it was typed changes only with the rate.
      typed[site.currency] = { rate: input.typedRate, on: typed[site.currency]?.rate === input.typedRate ? typed[site.currency].on : today }
    } else throw new Error('Type a rate above 0.')
  }
  await saveMarketplaceCreds('ebay', { ...creds, fields: { ...creds.fields, price_rules: JSON.stringify(rules), typed_rates: JSON.stringify(typed) } })
}

export interface ListingPrice {
  ourSku: string
  name: string
  /** By the site's rule, in the site's currency; null without a price or a rate. */
  rulePrice: number | null
  typedPrice: number | null
  why: string | null
}

/** Each offered option on one site: the price its rule gives beside the one typed for it. */
export async function listingPrices(creds: MarketplaceCreds, site: string, storeCurrency: string): Promise<{ currency: string; rows: ListingPrice[] }> {
  const s = siteById(site)
  if (!s) throw new Error('Unknown eBay site.')
  const productIds = await offeredProductIds()
  const [units, rows, typed] = await Promise.all([
    productIds.length ? loadSellableUnits('ebay', { productIds, images: false }) : Promise.resolve([]),
    skuRows(site),
    typedPrices(site),
  ])
  const rule = parsePriceRules(creds.fields.price_rules)[site]
  const rate = s.currency === storeCurrency ? 1 : await ebayRateSource(creds.fields)(s.currency, storeCurrency).catch(() => null)
  const bySku = new Map(units.filter(u => u.ourSku).map(u => [u.ourSku!, u]))
  return {
    currency: s.currency,
    rows: rows.map(r => {
      const u = bySku.get(r.ourSku)
      const price = u?.price ?? null
      const name = [u?.name, u?.variantName, u?.subVariantName].filter(Boolean).join(' · ') || r.ourSku
      return {
        ourSku: r.ourSku,
        name,
        rulePrice: price != null && rate ? sitePrice({ storePrice: price, rate, rule, typed: null }) : null,
        typedPrice: typed.get(r.ourSku) ?? null,
        why: price == null ? 'It has no price in the store.' : rate ? null : `There is no rate for ${s.currency}: type one in the eBay settings.`,
      }
    }),
  }
}

/** The month's selling limit and what is left of it, from what the store has listed. */
export async function sellingLimitView(adapter: Pick<EbayAdapter, 'limits'>) {
  const totals = await listedTotals()
  const { limit } = await adapter.limits()
  if (!limit) return { limit: null, used: null, left: null }
  const used = {
    quantity: totals.reduce((n, t) => n + t.quantity, 0),
    amount: Math.round(totals.filter(t => siteById(t.site)?.currency === limit.currency).reduce((n, t) => n + t.amount, 0) * 100) / 100,
  }
  return { limit, used, left: limitLeft(limit, used) }
}

/** The question before a refund: the sum in the buyer's currency and in the store's. */
export async function refundQuestion(adapter: EbayAdapter, creds: MarketplaceCreds, returnId: string, storeCurrency: string, opts: { withholdPercent?: number; keepShipping?: boolean }) {
  const ret = await adapter.afterSale().returnById(returnId)
  if (!ret.orderId) throw new Error('eBay names no order for this return.')
  const order = await readEbayOrder(adapter.client, ret.orderId)
  const q = quoteRefund(order, ret, opts)
  const rate = q.currency === storeCurrency ? 1 : await ebayRateSource(creds.fields)(q.currency, storeCurrency).catch(() => null)
  return { ret, quote: q, store: rate ? { amount: Math.round(q.amount * rate * 100) / 100, currency: storeCurrency } : null }
}

/** Sent only when staff confirm the very sum the question named. */
export async function sendRefund(
  adapter: EbayAdapter,
  creds: MarketplaceCreds,
  input: { returnId: string; confirmedAmount: number; withholdPercent?: number; reason?: string; keepShipping?: boolean },
  storeCurrency: string
) {
  const { ret, quote } = await refundQuestion(adapter, creds, input.returnId, storeCurrency, input)
  if (Math.round(quote.amount * 100) !== Math.round(input.confirmedAmount * 100))
    throw new Error(`The refund is now ${quote.amount.toFixed(2)} ${quote.currency}, not what was confirmed. Ask again.`)
  await adapter.afterSale().refundReturn(ret, { withholdPercent: input.withholdPercent, keepShipping: input.keepShipping, reason: input.reason as never })
  return quote
}

export function cancelReason(reason: unknown): CancelReason | null {
  return (CANCEL_REASONS as readonly string[]).includes(String(reason)) ? (reason as CancelReason) : null
}

/** eBay returns still open here, for the refund panel. */
export async function openReturns(): Promise<{ returnId: string; orderNumber: string | null; status: string }[]> {
  return queryMany(
    `SELECT r.external_return_id AS "returnId", o.order_number AS "orderNumber", r.status
       FROM marketplace_returns r LEFT JOIN orders o ON o.id = r.order_id
      WHERE r.channel = 'ebay' AND r.status NOT IN ('closed', 'cancelled') AND r.external_return_id NOT LIKE 'REFUND-%'
      ORDER BY r.created_at DESC LIMIT 100`
  )
}

/** eBay orders not yet sent, which staff may cancel with a reason. */
export async function cancellableOrders(): Promise<{ externalOrderId: string; orderNumber: string | null; status: string }[]> {
  return queryMany(
    `SELECT m.external_order_id AS "externalOrderId", o.order_number AS "orderNumber", m.status
       FROM marketplace_orders m LEFT JOIN orders o ON o.id = m.order_id
      WHERE m.channel = 'ebay' AND m.status IN ('created', 'accepted', 'packed')
      ORDER BY m.created_at DESC LIMIT 100`
  )
}
