import { designOffInr, planOffPaise } from './terms'
import type { CouponAddon, CouponBenefit } from './types'

// What a coupon can cost Jeffi at most, for the console's form. Pure; today's prices come from admin.ts couponPrices.

export interface CouponPrices {
  designInr: Record<'ai' | 'theme', number>
  /** A month of each store plan. */
  plans: { slug: string; name: string; monthlyInr: number }[]
  /** A month of each add-on. */
  addonInr: Record<CouponAddon, number>
}

/** AI spend on one site design (site-studio/allowance.ts), which a free one never earns back. */
export const AI_DESIGN_COST_INR = { from: 550, to: 850 } as const

/** Rupees a benefit takes off at most: on the dearest purchase it fits, over all its months. */
export function mostOffInr(b: CouponBenefit, prices: CouponPrices): number {
  switch (b.kind) {
    case 'design':
      return Math.max(...(['ai', 'theme'] as const).map(d => designOffInr(b, d, { priceInr: prices.designInr[d], dueInr: prices.designInr[d] })))
    case 'plan':
      return (Math.max(0, ...prices.plans.map(x => planOffPaise(b, { slug: x.slug, monthlyPaise: Math.round(x.monthlyInr * 100) }))) * b.months) / 100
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
