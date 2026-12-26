'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import LocaleLink from '@/components/i18n/LocaleLink'
import { cartCouponHref } from '@/components/visitor/coupons/terms'

interface Nudge {
  code: string
  saving: number
  shortfall: number
}

interface CouponNudgeProps {
  subtotal: number
  signedIn: boolean
  applying: boolean
  onApply: (code: string) => void
}

export default function CouponNudge({ subtotal, signedIn, applying, onApply }: CouponNudgeProps) {
  const t = useTranslations('checkout')
  const prices = useShopperPrices()
  const [nudge, setNudge] = useState<Nudge | null>(null)
  const amount = Math.round(subtotal * 100) / 100

  useEffect(() => {
    if (amount <= 0) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch(`/api/coupons/nudge?subtotal=${amount}`, { credentials: 'include', signal: controller.signal })
        .then(r => (r.ok ? r.json() : null))
        .then(data => setNudge(data?.nudge ?? null))
        .catch(() => {})
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [amount])

  if (!nudge || amount <= 0) return null

  const marks = {
    b: (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>,
    c: (chunks: ReactNode) => <span className="font-mono font-bold text-accent-700 dark:text-accent-300">{chunks}</span>,
  }

  return (
    <div className="ui-card mt-2 flex items-center justify-between gap-3 rounded-lg border border-dashed border-accent-300 dark:border-accent-700 bg-accent-50 dark:bg-accent-900/20 px-3 py-2">
      {nudge.shortfall > 0 ? (
        <p className="min-w-0 text-xs text-foreground-secondary">
          {t.rich('couponNudge.unlock', {
            ...marks,
            amount: prices.money(nudge.shortfall),
            code: nudge.code,
            saving: prices.money(nudge.saving),
          })}
        </p>
      ) : (
        <>
          <p className="min-w-0 text-xs text-foreground-secondary">
            {t.rich('couponNudge.use', { ...marks, code: nudge.code, saving: prices.money(nudge.saving) })}
          </p>
          {signedIn ? (
            <button
              type="button"
              onClick={() => onApply(nudge.code)}
              disabled={applying}
              className="relative hit-44 shrink-0 text-xs font-semibold text-accent-600 hover:text-accent-700 dark:text-accent-400 dark:hover:text-accent-300 disabled:opacity-50 transition-colors"
            >
              {applying ? t('couponNudge.applying') : t('couponNudge.apply')}
            </button>
          ) : (
            <LocaleLink
              href={`/login?redirect=${encodeURIComponent(cartCouponHref(nudge.code))}`}
              className="relative hit-44 shrink-0 text-xs font-semibold text-accent-600 hover:text-accent-700 dark:text-accent-400 dark:hover:text-accent-300 transition-colors"
            >
              {t('couponNudge.loginToApply')}
            </LocaleLink>
          )}
        </>
      )}
    </div>
  )
}
