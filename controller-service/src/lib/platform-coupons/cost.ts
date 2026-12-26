import { designOffInr, planOffPaise } from './terms'
import type { CouponAddon, CouponBenefit } from './types'

// What a coupon can cost Jeffi at most, for the console's form. Pure; today's prices come from admin.ts couponPrices.

export interface CouponPrices {
  designInr: Record<'ai' | 'theme', number>
  /** A month of each store plan with its servers and GST, as a plan coupon takes its share (the plan step's price). `servers` false: they have no price, the fee alone. */
  plans: { slug: string; name: string; monthlyInr: number; servers: boolean }[]
  /** A month of each add-on. */
  addonInr: Record<CouponAddon, number>
}

/** AI spend on one site design (site-studio/allowance.ts), which a free one never earns back. */
export const AI_DESIGN_COST_INR = { from: 550, to: 850 } as const

const paise = (p: CouponPrices['plans'][number]) => ({ slug: p.slug, monthlyPaise: Math.round(p.monthlyInr * 100) })

/** The plan a plan coupon takes the most off; null when it fits none. */
export function dearestPlan(b: CouponBenefit, prices: CouponPrices): CouponPrices['plans'][number] | null {
  const fits = prices.plans.filter(p => planOffPaise(b, paise(p)) > 0)
  return fits.length ? fits.reduce((a, p) => (p.monthlyInr > a.monthlyInr ? p : a)) : null
}

/** Rupees a benefit takes off at most: on the dearest purchase it fits, over all its months. */
export function mostOffInr(b: CouponBenefit, prices: CouponPrices): number {
  switch (b.kind) {
    case 'design':
      return Math.max(...(['ai', 'theme'] as const).map(d => designOffInr(b, d, { priceInr: prices.designInr[d], dueInr: prices.designInr[d] })))
    case 'plan': {
      const p = dearestPlan(b, prices)
      return p ? (planOffPaise(b, paise(p)) * b.months) / 100 : 0
    }
    case 'addon':
      return prices.addonInr[b.addon] * b.months
    case 'wallet_credit':
      return b.amountInr
  }
}

/** How many owners can take it at most; null = any number. */
export function mostOwners(c: { maxClaims: number | null; emails: string[] | null }): number | null {
  const n = Math.min(c.maxClaims ?? Infinity, c.emails?.length || Infinity)
  return Number.isFinite(n) ? n : null
}

/** Gives the AI's design away. */
export const freeAiDesign = (b: CouponBenefit) => b.kind === 'design' && b.design !== 'theme' && b.percentOff >= 100
