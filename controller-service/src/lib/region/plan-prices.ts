import 'server-only'
import { abroadPriceInr, documentPriceInr, messagePriceInr, type DocumentType } from '@jeffi/pricing'
import type { Catalog, PresetKey } from '@/lib/compute/spec'
import { addonPrices } from '@/lib/billing/requested-addons'
import { loadMessagePricing } from '@/lib/billing/message-pricing'
import { SHOWCASE_MULTILINGUAL_PRICE_INR, SHOWCASE_PICTURE_PRICE_INR, SHOWCASE_PRICE_INR, SHOWCASE_REDESIGN_PRICE_INR } from '@/lib/showcase/types'
import { controlPlanePool } from '@/lib/tenant-registry'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import { computePlans, getCatalog, type PlanOption } from '@controller/lib/compute/catalog'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { CORRECTIONS_FREE_PER_WEEK, CORRECTION_PRICE_INR, DESIGN_PRICES } from '@controller/lib/site-studio/allowance'
import { toCoupon, whyNot } from '@controller/lib/platform-coupons/claims'
import { planOffPaise } from '@controller/lib/platform-coupons/terms'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'
import { HOME_COUNTRY, normalCountry } from './signup-countries'
import {
  chargedMonthInr, localAmount, planSizes, sizeSpec, splitTax,
  type AddonLineId, type Amount, type BookOffer, type PlanPrice, type PlanPriceBook, type SizePrice, type UnitId, type UnitPrice,
} from './plan-price-book'

// The store plans' prices for one country: the pricing page shows them, the plan choice prices with the same functions
// (./plan-price-book.ts), the checkout charges them. India: plan fee with GST in it, servers at the plan's margin with GST
// on top, whole rupees. Abroad, until the console sets a country's currency and tax: the same rupee totals, no tax line.

const r2 = (n: number) => Math.round(n * 100) / 100
const TTL_MS = 60_000
const memo = new Map<string, { at: number; book: Promise<PlanPriceBook> }>()

type Tax = PlanPriceBook['tax']
type Offer = BookOffer & { benefit: Extract<CouponBenefit, { kind: 'plan' }> }

interface Ctx {
  catalog: Catalog
  tax: Tax
  months: number
  offer: Offer | null
  local: (inr: number) => number
}

function pair(monthInr: number, c: Ctx): { month: Amount; year: Amount } {
  const month = c.local(monthInr)
  return { month: splitTax(month, c.tax), year: splitTax(r2(month * c.months), c.tax) }
}

function sizePrice(plan: PlanOption, size: PresetKey, c: Ctx): SizePrice | null {
  const monthInr = chargedMonthInr(sizeSpec(size), plan, c.catalog)
  if (monthInr == null) return null
  const out: SizePrice = { size, ...pair(monthInr, c) }
  if (size !== 'shared') {
    const db = chargedMonthInr(sizeSpec(size, true), plan, c.catalog)
    if (db != null) out.dedicatedDb = pair(db, c)
  }
  const off = c.offer ? planOffPaise(c.offer.benefit, { slug: plan.slug, monthlyPaise: monthInr * 100 }) / 100 : 0
  if (c.offer && off > 0) out.offer = { month: splitTax(c.local(r2(monthInr - off)), c.tax), months: c.offer.months }
  return out
}

function planPrice(plan: PlanOption, c: Ctx): PlanPrice | null {
  const { sizes, start } = planSizes(plan)
  const priced = sizes.map(k => sizePrice(plan, k, c)).filter((s): s is SizePrice => !!s)
  if (!priced.length) return null
  const defaultSize = priced.some(s => s.size === start) ? start : priced[0].size
  return { slug: plan.slug, name: plan.name, tier: plan.tier, defaultSize, sizes: priced }
}

/** The newest coupon the portal offers by itself that anyone new in the country may take, with a plan benefit; null when none. */
export async function publicOffer(country: string, now = new Date()): Promise<Offer | null> {
  const rows = (
    await controlPlanePool().query(
      `SELECT p.*, (SELECT count(*)::int FROM platform_coupon_claims c WHERE c.coupon_id = p.id) AS claims
         FROM platform_coupons p
        WHERE p.offered AND p.status = 'active' AND (p.starts_at IS NULL OR p.starts_at <= $1) AND (p.ends_at IS NULL OR p.ends_at > $1)
        ORDER BY p.created_at DESC LIMIT 20`,
      [now]
    )
  ).rows
  // Someone who hasn't signed up: on no coupon's address list, never paid, the country's side of a regional coupon.
  const someone = { email: '', india: country === HOME_COUNTRY, paid: false, store: null }
  for (const r of rows) {
    const coupon = toCoupon(r)
    if (whyNot(coupon, someone, Number(r.claims), now.getTime())) continue
    const benefit = coupon.benefits.find((b): b is Offer['benefit'] => b.kind === 'plan')
    if (!benefit) continue
    return {
      code: coupon.code,
      percentOff: benefit.percentOff,
      amountOff: benefit.amountOffInr,
      months: benefit.months,
      plans: benefit.plans,
      endsAt: coupon.endsAt,
      left: coupon.maxClaims == null ? null : coupon.maxClaims - Number(r.claims),
      benefit,
    }
  }
  return null
}

const DOCUMENTS: DocumentType[] = ['invoice', 'quotation', 'receipt', 'packing_slip', 'label', 'purchase_order']

/** Per message (to the country's own numbers), per document and per AI job. */
function unitPrices(country: string, local: (inr: number) => number): UnitPrice[] {
  const india = country === HOME_COUNTRY
  const rows: (Omit<UnitPrice, 'amount'> & { inr: number | null })[] = [
    { id: 'sms', inr: india ? messagePriceInr('sms') : abroadPriceInr('sms', country) },
    { id: 'whatsapp', inr: india ? messagePriceInr('whatsapp') : abroadPriceInr('whatsapp', country) },
    { id: 'email', inr: messagePriceInr('email') },
    ...DOCUMENTS.map(d => ({ id: d as UnitId, inr: documentPriceInr(d) })),
    { id: 'site_design_ai', inr: DESIGN_PRICES.ai.priceInr, list: DESIGN_PRICES.ai.listInr },
    { id: 'site_design_theme', inr: DESIGN_PRICES.theme.priceInr, list: DESIGN_PRICES.theme.listInr },
    { id: 'studio_change', inr: CORRECTION_PRICE_INR, freePerWeek: CORRECTIONS_FREE_PER_WEEK },
    { id: 'showcase_redesign', inr: SHOWCASE_REDESIGN_PRICE_INR },
    { id: 'showcase_picture', inr: SHOWCASE_PICTURE_PRICE_INR },
  ]
  return rows
    .filter(r => r.inr != null && r.inr > 0)
    .map(({ inr, list, ...r }) => ({ ...r, amount: local(inr!), ...(list && list > inr! ? { list: local(list) } : {}) }))
}

async function makeBook(country: string, now: Date): Promise<PlanPriceBook> {
  const india = country === HOME_COUNTRY
  // The message sheet is loaded with the rest: the unit prices read it.
  const [catalog, plans, addons, offer] = await Promise.all([
    getCatalog(),
    computePlans(),
    addonPrices().catch(() => []),
    publicOffer(country, now).catch(() => null),
    loadMessagePricing().catch(() => null),
  ])
  const money = { currency: PLATFORM_CURRENCY, fx: null }
  const local = (inr: number) => localAmount(money, inr)
  const tax: Tax = india ? { name: 'GST', rate: catalog.settings.gstRate, shown: true } : { name: null, rate: 0, shown: false }
  const c: Ctx = { catalog, tax, months: YEARLY_MULTIPLIER, offer, local }
  const monthly: [AddonLineId, number | undefined][] = [
    ['messaging', addons.find(a => a.id === 'messaging')?.priceInr],
    ['ad_free', addons.find(a => a.id === 'ad_free')?.priceInr],
    ['showcase_site', SHOWCASE_PRICE_INR],
    ['showcase_multilingual', SHOWCASE_MULTILINGUAL_PRICE_INR],
  ]
  const bookOffer = offer ? (({ benefit: _b, ...rest }: Offer): BookOffer => rest)(offer) : null
  return {
    country,
    ...money,
    tax,
    yearlyMonths: YEARLY_MULTIPLIER,
    plans: [...plans].sort((a, b) => a.tier - b.tier).map(p => planPrice(p, c)).filter((p): p is PlanPrice => !!p),
    addons: monthly.filter((a): a is [AddonLineId, number] => !!a[1] && a[1] > 0).map(([id, inr]) => ({ id, month: splitTax(local(inr), tax) })),
    units: unitPrices(country, local),
    offer: bookOffer,
    at: now.toISOString(),
  }
}

/** The store plans' prices for a country (ISO alpha-2; one we don't know is priced as abroad). Kept a minute per country. */
export async function planPricesFor(country: string, opts: { now?: Date; fresh?: boolean } = {}): Promise<PlanPriceBook> {
  const code = normalCountry(country) || HOME_COUNTRY
  const hit = memo.get(code)
  if (!opts.fresh && !opts.now && hit && Date.now() - hit.at < TTL_MS) return hit.book
  const book = makeBook(code, opts.now ?? new Date())
  if (!opts.now) {
    memo.set(code, { at: Date.now(), book })
    book.catch(() => memo.delete(code))
  }
  return book
}
