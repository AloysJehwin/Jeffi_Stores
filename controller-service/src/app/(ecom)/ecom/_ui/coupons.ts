import { COUPON_REFUSALS, type CouponRefusal, type CouponSource, type OwnerCoupon } from '@controller/lib/platform-coupons/types'

// Coupons in the browser: taking one, telling the page about one that came outside its own field (a link, an offer), and
// keeping the two notices about them apart.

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

const CAME = 'jeffi:coupon-came'
/** A coupon came by a link or an offer: the fields and prices on the page read again. */
export const announceCoupon = () => void window.dispatchEvent(new Event(CAME))
export function onCouponCame(fn: () => void): () => void {
  window.addEventListener(CAME, fn)
  return () => window.removeEventListener(CAME, fn)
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
