'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useToast } from '@/contexts/ToastContext'
import type { AccountCoupon, CouponStatus } from '@/lib/rewards/account-coupons'
import { cartCouponHref } from '@/components/visitor/coupons/terms'
import { useCouponTerms } from '@/components/visitor/coupons/useCouponTerms'

const STATUS_STYLES: Record<CouponStatus, string> = {
  usable: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  used: 'bg-surface-secondary text-foreground-secondary',
  expired: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
}

/** Account → Rewards: every personal coupon with its status; usable ones go to the cart. */
export default function AccountCoupons({ coupons }: { coupons: AccountCoupon[] }) {
  const t = useTranslations('account')
  const { couponTerms, formatExpiry } = useCouponTerms()
  const { showToast } = useToast()
  const ref = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)

  // The section loads after the page, so a #coupons link needs a nudge to land on it.
  useEffect(() => {
    if (scrolled.current || coupons.length === 0 || window.location.hash !== '#coupons') return
    scrolled.current = true
    ref.current?.scrollIntoView({ block: 'start' })
  }, [coupons.length])

  if (coupons.length === 0) return null

  const validity = (until: string) => {
    const date = formatExpiry(until)
    return new Date(until) <= new Date() ? t('coupons.expiredOn', { date }) : t('coupons.validTill', { date })
  }

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      showToast(t('coupons.copied'), 'success')
    } catch {
      showToast(t('coupons.copyFailed'), 'error')
    }
  }

  return (
    <div
      id="coupons"
      ref={ref}
      className="ui-card scroll-mt-24 bg-surface-elevated rounded-xl shadow-sm border border-border-default p-5 sm:p-6"
    >
      <h2 className="ui-heading font-semibold text-foreground">{t('coupons.title')}</h2>
      <p className="mt-1 text-sm text-foreground-secondary">
        {t('coupons.intro')}
      </p>
      <ul className="mt-4 space-y-3">
        {coupons.map(coupon => {
          const usable = coupon.status === 'usable'
          return (
            <li key={coupon.id} className="rounded-lg border border-dashed border-border-default px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className={`font-mono font-semibold break-all ${usable ? 'text-foreground' : 'text-foreground-muted line-through'}`}
                    >
                      {coupon.code}
                    </p>
                    <span className={`ui-badge inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[coupon.status]}`}>
                      {/* i18n-keys: account.coupons.status.* */}
                      {t(`coupons.status.${coupon.status}`)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-foreground-secondary">{couponTerms(coupon, { expiry: false })}</p>
                  <p className="text-xs text-foreground-muted">
                    {/* i18n-keys: account.coupons.source.* */}
                    {coupon.source === 'store' ? (coupon.label ? <bdi>{coupon.label}</bdi> : t('coupons.source.store')) : t(`coupons.source.${coupon.source}`)}
                    {coupon.validUntil ? ` · ${validity(coupon.validUntil)}` : ''}
                  </p>
                </div>
                {usable && (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copy(coupon.code)}
                      aria-label={t('coupons.copyAria', { code: coupon.code })}
                      className="ui-btn inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 rounded-lg border border-border-default text-sm text-foreground-secondary hover:bg-surface-secondary"
                    >
                      {t('coupons.copy')}
                    </button>
                    <LocaleLink
                      href={cartCouponHref(coupon.code)}
                      className="ui-btn inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 rounded-lg bg-accent-500 text-sm font-medium text-white hover:bg-accent-600"
                    >
                      {t('coupons.apply')}
                    </LocaleLink>
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
