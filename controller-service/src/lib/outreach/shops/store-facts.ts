import 'server-only'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { commissionPct } from '@/lib/payments/razorpay-route'
import { SHOWCASE_PRICE_INR, SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { controlPlanePool } from '@/lib/tenant-registry'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { computePlans, getCatalog } from '@controller/lib/compute/catalog'
import { planMonth } from '@controller/lib/compute/pricing'
import { toCoupon, whyNot } from '@controller/lib/platform-coupons/claims'
import { PREVIEW_DAYS } from '@controller/lib/store-preview/model'

// What a caller, a mail or a chat may say about an online store in India, in English for the agent to read. Prices, our
// share of a sale and the offer are read from the settings each time: nothing is said that the sign-up would not show.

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
async function runningOffer(now: Date): Promise<StoreOffer | null> {
  const { rows } = await controlPlanePool().query(
    `SELECT p.*, (SELECT count(*)::int FROM platform_coupon_claims c WHERE c.coupon_id = p.id) AS claims
       FROM platform_coupons p WHERE p.offered AND p.status = 'active' ORDER BY p.created_at DESC LIMIT 20`
  )
  const someone = { email: '', india: true, paid: false, store: null }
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

export async function storeFacts(now = new Date()): Promise<StoreFacts> {
  const [month, offer] = await Promise.all([lowestMonthInr(), runningOffer(now).catch(() => null)])
  return { price: month ? inr(month) : null, share: Math.round(commissionPct() * 1000) / 10, offer }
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
      ? `- What it costs: from ${f.price} a month with GST, the server included; by the month, or a year for the price of ${YEARLY_MULTIPLIER} months; they can stop at any time.`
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
    `- If a store is more than they need: a Showcase website, one page about their shop, is made for free, stays free for ${SHOWCASE_TRIAL_DAYS} days once it is live, then costs ${inr(SHOWCASE_PRICE_INR)} a month and needs no papers. Our team can make one.`,
    '- Money and papers on a call: never. We never ask for an OTP, a card, a bank account or a PAN on a call, and nothing is paid on it.',
  ]
}
