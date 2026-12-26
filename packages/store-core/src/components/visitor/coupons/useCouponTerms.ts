'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { CouponTermsInput } from './terms'

/** A coupon's offer, terms and expiry in the visitor's language and the store's currency and time zone. */
export function useCouponTerms() {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  return useMemo(() => {
    const money = (n: number) => fmt.money(n, { fractionDigits: Number.isInteger(n) ? 0 : 2 })
    const couponOff = (c: CouponTermsInput) => {
      if (c.discountType !== 'percentage') return t('couponTerms.fixed', { amount: money(c.value) })
      return c.maxDiscount
        ? t('couponTerms.percentCapped', { percent: c.value, max: money(c.maxDiscount) })
        : t('couponTerms.percent', { percent: c.value })
    }
    const couponTerms = (c: CouponTermsInput, opts: { expiry?: boolean } = {}) => {
      const offer = couponOff(c)
      const terms = c.minPurchase > 0 ? t('couponTerms.withMin', { offer, min: money(c.minPurchase) }) : offer
      if (opts.expiry === false || !c.validUntil) return terms
      return t('couponTerms.withExpiry', { terms, date: fmt.date(c.validUntil, { day: 'numeric', month: 'short' }) })
    }
    const formatExpiry = (iso: string) => fmt.date(iso, { day: 'numeric', month: 'short', year: 'numeric' })
    return { couponOff, couponTerms, formatExpiry }
  }, [t, fmt])
}
