'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useCouponTerms } from '@/components/visitor/coupons/useCouponTerms'
import { useAuth } from '@/contexts/AuthContext'
import { cartCouponHref } from '@/components/visitor/coupons/terms'

interface Coupon {
  id: string
  code: string
  description: string | null
  discount_type: string
  discount_value: number
  valid_until: string | null
}

export default function ReviewCouponPopup() {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const localize = useLocalizedHref()
  const { couponOff } = useCouponTerms()
  const { user } = useAuth()
  const [coupon, setCoupon] = useState<Coupon | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!user) return
    if (sessionStorage.getItem('rfcoupon_dismissed') === '1') return

    fetch('/api/user/review-coupons')
      .then(r => r.json())
      .then(data => {
        if (data.coupon) {
          setCoupon(data.coupon)
          setVisible(true)
        }
      })
      .catch(() => {})
  }, [user])

  if (!visible || !coupon) return null

  const discountText = couponOff({
    discountType: coupon.discount_type === 'percentage' ? 'percentage' : 'fixed',
    value: Number(coupon.discount_value),
    minPurchase: 0,
    maxDiscount: null,
  })

  const dismiss = () => {
    sessionStorage.setItem('rfcoupon_dismissed', '1')
    setVisible(false)
  }

  return (
    <div role="region" data-foot-bar="" aria-label={t('reviewCoupon.title')} className="ui-raised fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] [body:has([data-bottom-bar])_&]:bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:end-4 sm:bottom-4 sm:w-72 z-50 bg-surface-elevated rounded-2xl shadow-2xl border border-border-default overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
      <div className="bg-secondary-800 px-4 py-2.5 flex items-center justify-between">
        <span className="text-white text-xs font-semibold">{t('reviewCoupon.title')}</span>
        <button type="button" onClick={dismiss} aria-label={t('reviewCoupon.dismiss')} className="relative hit-44 min-w-[24px] min-h-[24px] text-white/80 hover:text-white text-lg leading-none">
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className="p-4 space-y-3">
        <div className="bg-gradient-to-r from-orange-700 to-orange-800 rounded-xl p-3 text-white text-center space-y-0.5">
          <p className="text-xs font-medium opacity-90">{t('reviewCoupon.onNextOrder', { discount: discountText })}</p>
          <p className="text-xl font-black tracking-widest break-all">{coupon.code}</p>
          {coupon.description && <p className="text-xs opacity-80">{coupon.description}</p>}
          {coupon.valid_until && (
            <p className="text-xs opacity-70">
              {t('reviewCoupon.validUntil', {
                date: fmt.date(coupon.valid_until, { day: 'numeric', month: 'long', year: 'numeric' }),
              })}
            </p>
          )}
        </div>
        <a
          href={localize(cartCouponHref(coupon.code))}
          className="ui-btn block max-md:flex max-md:items-center max-md:justify-center max-md:min-h-control w-full py-2.5 max-md:py-2 bg-green-700 hover:bg-green-800 text-white rounded-xl text-sm font-bold text-center transition-colors"
          onClick={dismiss}
        >
          {t('reviewCoupon.applyInCart')}
        </a>
      </div>
    </div>
  )
}
