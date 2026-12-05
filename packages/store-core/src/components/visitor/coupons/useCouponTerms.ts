'use client'

import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatMoney } from '@jeffi/i18n'
import type { CouponTermsInput } from './terms'

const money = (n: number) => formatMoney(n, { fractionDigits: Number.isInteger(n) ? 0 : 2 })

/** couponOff, couponTerms and formatExpiry from ./terms, in the visitor's language. */
export function useCouponTerms() {
  const t = useTranslations('checkout')
  const locale = useLocale()
  return useMemo(() => {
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
      return t('couponTerms.withExpiry', { terms, date: formatDate(c.validUntil, locale, { day: 'numeric', month: 'short' }) })
    }
    const formatExpiry = (iso: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' })
    return { couponOff, couponTerms, formatExpiry }
  }, [t, locale])
}
