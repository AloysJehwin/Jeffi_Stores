import { COUPON_REFUSALS, type CouponBenefit, type CouponRefusal, type CouponSource, type OwnerCoupon } from '@controller/lib/platform-coupons/types'

// Coupons in the browser: taking one, the one the portal offers, telling the page when the owner's coupons change (a link, an
// offer, a code typed elsewhere on it), and keeping the two notices about them apart.

export type CouponAnswer = { coupon: OwnerCoupon } | { reason: CouponRefusal } | { failed: true }

/** Takes a code for the signed-in owner. `failed`: no answer, the code may still be good. */
export async function takeCoupon(code: string, from: CouponSource): Promise<CouponAnswer> {
  try {
    const r = await fetch('/api/ecom/coupons', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, from }) })
    if (r.status === 429) return { reason: 'tooManyTries' }
    const data = await r.json().catch(() => ({}))
    if (r.ok && data.coupon) return { coupon: data.coupon as OwnerCoupon }
    if (r.status >= 500 || !data.reason) return { failed: true }
    return { reason: (COUPON_REFUSALS as readonly unknown[]).includes(data.reason) ? (data.reason as CouponRefusal) : 'unknown' }
  } catch {
    return { failed: true }
  }
}

/** A coupon the portal offers the owner by itself. */
export type CouponOffer = { code: string; benefits: CouponBenefit[]; endsAt: string | null }
export async function readCouponOffer(): Promise<CouponOffer | null> {
  try {
    const r = await fetch('/api/ecom/coupons', { cache: 'no-store' })
    return r.ok ? ((await r.json()).offer ?? null) : null
  } catch {
    return null
  }
}

const CHANGED = 'jeffi:coupons-changed'
/** The owner's coupons changed: the fields and prices on the page read again. */
export const couponsChanged = () => void window.dispatchEvent(new Event(CHANGED))
export function onCouponsChanged(fn: () => void): () => void {
  window.addEventListener(CHANGED, fn)
  return () => window.removeEventListener(CHANGED, fn)
}

// What became of a link's coupon is said first, the welcome card waits for it: never two notices side by side.
let told: Promise<void> = Promise.resolve()
/** Resolves once a link's coupon has been said; at once without one. */
export const linkTold = () => told
/** There is a link's coupon to say: `linkTold` waits until the returned function is called. */
export function tellLinkFirst(): () => void {
  let done = () => {}
  told = new Promise(res => {
    done = res
  })
  return done
}
