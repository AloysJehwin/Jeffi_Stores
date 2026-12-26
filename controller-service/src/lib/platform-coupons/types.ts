// Coupons of the platform: money off what a store owner pays Jeffi for (the site's design, the plan, add-ons) or wallet
// credit. Made in the console, taken in the owner portal. A shop's own coupons are another thing (the store's `coupons`
// table). Client-safe: types and limits only.

export const COUPON_STATUSES = ['active', 'paused', 'ended'] as const
export type CouponStatus = (typeof COUPON_STATUSES)[number]

export const COUPON_ADDONS = ['messaging_addon', 'ad_free', 'showcase_site', 'showcase_multilingual'] as const
export type CouponAddon = (typeof COUPON_ADDONS)[number]

export type CouponBenefit =
  /** The design in "Your site": the AI's, a ready theme, or whichever the owner picks. 100 percent = free. */
  | { kind: 'design'; design: 'ai' | 'theme' | 'any'; percentOff: number }
  /** Off the store plan for `months` months, by percent (100 = free) or by rupees a month; null `plans` = any plan. */
  | { kind: 'plan'; percentOff: number | null; amountOffInr: number | null; months: number; plans: string[] | null }
  /** An add-on without its price for `months` months. */
  | { kind: 'addon'; addon: CouponAddon; months: number }
  /** Rupees into the store's wallet, once. */
  | { kind: 'wallet_credit'; amountInr: number }
export type CouponBenefitKind = CouponBenefit['kind']

export const COUPON_LIMITS = { codeMin: 3, codeMax: 32, nameMax: 120, noteMax: 1000, benefits: 4, planMonths: 12, addonMonths: 24, walletInr: 10_000, emails: 500 } as const
/** Capitals, digits and dashes; typed small letters and spaces are put right first. */
export const COUPON_CODE = /^[A-Z0-9](?:[A-Z0-9-]{1,30})[A-Z0-9]$/
export const cleanCouponCode = (typed: string) => typed.trim().toUpperCase().replace(/\s+/g, '')

export interface PlatformCoupon {
  id: string
  code: string
  /** For staff; owners never see it. */
  name: string
  note: string | null
  benefits: CouponBenefit[]
  status: CouponStatus
  startsAt: string | null
  endsAt: string | null
  /** How many owners may take it; null = any number. */
  maxClaims: number | null
  /** Days an owner has to use it after taking it; null = no such limit. */
  useWithinDays: number | null
  /** 'new': only owners who have not paid for a plan yet. */
  audience: 'everyone' | 'new'
  region: 'any' | 'india' | 'abroad'
  /** Only these owners' sign-in addresses; null = whoever has the code. */
  emails: string[] | null
  /** The portal offers it by itself to owners who can take it (the newest such coupon). */
  offered: boolean
  createdAt: string
  updatedAt: string
}

/** What an owner took and what of it is left. */
export interface OwnerCoupon {
  claimId: string
  code: string
  usableUntil: string | null
  /** `held`: a payment under way holds it. */
  benefits: { benefit: CouponBenefit; state: 'open' | 'held' | 'used' }[]
}

/** Why a code is refused: controller.ecom `coupons.refused.<reason>`. */
export const COUPON_REFUSALS = ['unknown', 'notStarted', 'ended', 'usedUp', 'notForYou', 'notNew', 'region', 'taken', 'tooManyTries'] as const
export type CouponRefusal = (typeof COUPON_REFUSALS)[number]

export type CouponSource = 'link' | 'your_site' | 'plan' | 'billing' | 'offer' | 'staff'

/** What a coupon does to a plan's bill, beside the bill itself. */
export interface PlanCoupon {
  code: string
  /** Taken off each month's price while it lasts. */
  offPaise: number
  months: number
  /** A store's first payment: these months at once, at the lower price; the normal price starts after them. */
  firstPaise: number | null
  /** The monthly price once it is over. */
  thenPaise: number
}

// The portal's API (owner session):
//   GET    /api/ecom/coupons            → { coupons: OwnerCoupon[]; offer: { code: string; benefits: CouponBenefit[]; endsAt: string | null } | null }
//   POST   /api/ecom/coupons            { code, from: CouponSource } → { coupon: OwnerCoupon } | { error, reason: CouponRefusal } (404/409/429)
//   DELETE /api/ecom/coupons/[claimId]  → { ok: true }, only while nothing of it is held or used
//   design quote lines carry couponInr and couponCode; paying a design that costs nothing answers { paid: true } without a checkout
//   plan and add-on quotes carry coupon: PlanCoupon | null
// The console's API (scope marketing):
//   GET/POST /api/controller/coupons, GET/PATCH/DELETE /api/controller/coupons/[id] (delete only while nobody took it)
