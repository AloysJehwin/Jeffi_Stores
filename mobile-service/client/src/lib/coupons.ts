import { getTranslations } from '../i18n'
import { fmtDate, inr } from './format'

// Mirror of controller-service components/visitor/coupons/terms.ts.

export interface CouponTermsInput {
  discountType: 'fixed' | 'percentage'
  value: number
  minPurchase: number
  maxDiscount: number | null
  validUntil?: string | null
}

export const rupees = (n: number) => `₹${inr(n).replace(/\.00$/, '')}`

export const formatExpiry = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })

/** "10% off (up to ₹150) on orders of ₹500 or more · valid till 12 Nov" */
export function couponTerms(c: CouponTermsInput, opts: { expiry?: boolean } = {}): string {
  const tr = getTranslations('mobile.coupons')
  const min = c.minPurchase > 0 ? rupees(c.minPurchase) : ''
  let terms: string
  if (c.discountType !== 'percentage') {
    const amount = rupees(c.value)
    terms = min ? tr('terms.amountMin', { amount, min }) : tr('terms.amount', { amount })
  } else if (c.maxDiscount) {
    const values = { percent: c.value, max: rupees(c.maxDiscount) }
    terms = min ? tr('terms.percentUpToMin', { ...values, min }) : tr('terms.percentUpTo', values)
  } else {
    terms = min ? tr('terms.percentMin', { percent: c.value, min }) : tr('terms.percent', { percent: c.value })
  }
  if (opts.expiry === false || !c.validUntil) return terms
  return tr('terms.validTill', { terms, date: fmtDate(c.validUntil, { day: 'numeric', month: 'short' }) })
}
