import 'server-only'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { commissionPct } from '@/lib/payments/razorpay-route'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { controlPlanePool } from '@/lib/tenant-registry'
import { couponsApply } from '@controller/lib/billing/currency'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { computePlans, getCatalog } from '@controller/lib/compute/catalog'
import { planMonth } from '@controller/lib/compute/pricing'
import { toCoupon, whyNot } from '@controller/lib/platform-coupons/claims'
import { bookMoney, fromAmount } from '@controller/lib/region/plan-price-book'
import { planPricesFor } from '@controller/lib/region/plan-prices'
import { showcasePrices } from '@controller/lib/region/showcase-prices'
import { HOME_COUNTRY, normalCountry } from '@controller/lib/region/signup-countries'
import { PREVIEW_DAYS } from '@controller/lib/store-preview/model'
import { spokenPrice } from '../offer'

// What a caller, a mail or a chat may say about an online store, in English for the agent to read. Prices, our share of a
// sale and the offer are read from the settings each time: nothing is said that the sign-up would not show. The shop's
// country decides the prices and the offer; the other lines describe a store in India.

export interface StoreOffer {
  /** Off the store plan: "50 percent" or "₹500 a month". */
  plan: { off: string; months: number; plans: string[] | null } | null
  /** The design made by AI costs nothing. */
  freeDesign: boolean
  /** How many owners may still take it; null: any number. */
  left: number | null
}

export interface StoreFacts {
  /** The smallest plan a month, its server and GST in it: "₹2,638"; null when it can't be worked out now. */
  price: string | null
  /** Whether that price has GST in it: only in India. */
  gst: boolean
  /** A Showcase website a month after its free days; null when a country's price can't be read now. */
  showcase: string | null
  /** Our share of a sale, in percent. */
  share: number
  offer: StoreOffer | null
}

const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: 0 })

async function lowestMonthInr(): Promise<number | null> {
  try {
    const [plans, catalog] = await Promise.all([computePlans(), getCatalog()])
    const months = plans.map(p => planMonth(p, catalog).total)
    return months.length ? Math.min(...months) : null
  } catch {
    return null
  }
}

/** What the portal offers a new owner by itself: the newest coupon they could take, as couponOffer picks it once they signed up. */
async function runningOffer(now: Date, india: boolean): Promise<StoreOffer | null> {
  const { rows } = await controlPlanePool().query(
    `SELECT p.*, (SELECT count(*)::int FROM platform_coupon_claims c WHERE c.coupon_id = p.id) AS claims
       FROM platform_coupons p WHERE p.offered AND p.status = 'active' ORDER BY p.created_at DESC LIMIT 20`
  )
  const someone = { email: '', india, paid: false, store: null }
  const row = rows.find(r => !whyNot(toCoupon(r), someone, Number(r.claims), now.getTime()))
  if (!row) return null
  const { benefits, maxClaims } = toCoupon(row)
  const plan = benefits.find(b => b.kind === 'plan')
  const freeDesign = benefits.some(b => b.kind === 'design' && b.design !== 'theme' && b.percentOff >= 100)
  if (!plan && !freeDesign) return null
  return {
    plan: plan ? { off: plan.percentOff ? `${plan.percentOff} percent` : `${inr(plan.amountOffInr ?? 0)} a month`, months: plan.months, plans: plan.plans } : null,
    freeDesign,
    left: maxClaims == null ? null : maxClaims - Number(row.claims),
  }
}

/** Abroad: the lowest price of the country's price list, in the currency it is billed in, and whether coupons hold there. */
async function abroad(country: string): Promise<{ price: string | null; coupons: boolean }> {
  const book = await planPricesFor(country).catch(() => null)
  const months = book?.plans.flatMap(p => fromAmount(p, 'monthly')?.total ?? []) ?? []
  return { price: book && months.length ? bookMoney(book, Math.min(...months), 'en') : null, coupons: !!book && couponsApply(book.currency) }
}

/** What may be said to a shop in `country`; India when none is given. */
export async function storeFacts(now = new Date(), country?: string | null): Promise<StoreFacts> {
  const share = Math.round(commissionPct() * 1000) / 10
  const code = normalCountry(country) || HOME_COUNTRY
  if (code === HOME_COUNTRY) {
    const [month, offer] = await Promise.all([lowestMonthInr(), runningOffer(now, true).catch(() => null)])
    return { price: month ? inr(month) : null, gst: true, showcase: spokenPrice('showcase_site'), share, offer }
  }
  const [{ price, coupons }, showcase] = await Promise.all([abroad(code), showcasePrices({ country: code }, 'en').then(p => p.showcase_site.text, () => null)])
  return { price, gst: false, showcase, share, offer: coupons ? await runningOffer(now, false).catch(() => null) : null }
}

const offerLine = (o: StoreOffer | null): string => {
  if (!o) return '- There is no offer or discount now. Promise none.'
  const parts = [
    o.plan && `${o.plan.off} off the plan for the first ${o.plan.months} months${o.plan.plans ? ` (only with the plan ${o.plan.plans.join(' or ')})` : ''}`,
    o.freeDesign && 'a design made by AI at no cost',
  ].filter(Boolean)
  return `- Offer for a new store now: ${parts.join(', and ')}. The sign-up offers it by itself, no code is needed. Tell it when they ask what it costs, never as pressure: no "only today", no "nearly gone".`
}

/** The lines for the agent. `setupHours`: within how many hours our team sets a store up; left out, no time is promised. */
export function storeLines(f: StoreFacts, o: { setupHours?: number | null } = {}): string[] {
  return [
    '- The online store: a shop of their own on the web, under their own name. Customers see the products with prices, order, and pay by UPI, card, netbanking or cash on delivery. Orders, stock and GST bills are in one place that works on a phone.',
    `- The look we send: their shop's name, example products of their trade (what they name on the call comes first) and a ready-made design, on a link only they get. It costs nothing, nobody can buy there and nothing is live. It closes by itself after ${PREVIEW_DAYS} days, and "Remove" on it deletes it at once.`,
    f.price
      ? `- What it costs: from ${f.price} a month${f.gst ? ' with GST' : ''}, the server included; by the month, or a year for the price of ${YEARLY_MULTIPLIER} months; they can stop at any time.`
      : '- What it costs: a monthly plan by size. You have no figure now: our team tells them.',
    `- Our share: ${f.share} percent of each sale paid through our payment account, and of each cash-on-delivery order. Online payments into a payment account of their own carry no share. Whoever asks what it costs hears the monthly price and this share in the same answer.`,
    "- Also paid as used: parcels, messages to their customers, and the payment company's own fee.",
    offerLine(f.offer),
    '- What they need: PAN, a bank account and the GST certificate. Without GST another registration proof, such as a Udyam certificate; whether they need GST is for their accountant to say. Food needs an FSSAI licence.',
    `- How it goes: "Make this my store" on the link starts the sign-up; they add their papers, we check them, they pay, and the store is live one to two working days after the check.${o.setupHours ? ` Our team sets it up with them within ${o.setupHours} hours after that check.` : ' Promise no other date.'}`,
    '- Their products: a list they already have can be brought in at one go, or they add them on the phone. Our team helps with the start.',
    '- Web address: the store has one under our name from the first day. One of their own can be bought through us with every plan; one they already own needs a bigger plan.',
    '- Delivery: parcels are booked from the store with a delivery company, and the customer can follow them.',
    '- They already sell on Instagram, WhatsApp, Amazon or Flipkart: good, they keep that. A store of their own is one more place, under their own name. Never talk another company down.',
    `- If a store is more than they need: a Showcase website, one page about their shop, is made for free, stays free for ${SHOWCASE_TRIAL_DAYS} days once it is live, then costs ${f.showcase ? `${f.showcase} a month` : 'a monthly price our team tells them'} and needs no papers. Our team can make one.`,
    '- Money and papers on a call: never. We never ask for an OTP, a card, a bank account or a PAN on a call, and nothing is paid on it.',
  ]
}
