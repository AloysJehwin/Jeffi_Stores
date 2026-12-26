'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'

interface FreeDeliveryRule {
  freeThreshold: number
  weightLimitKg: number
}

/** `className`: a wrapper of the design's own, drawn only with the bar in it. */
export default function FreeShippingProgress({ subtotal, className }: { subtotal: number; className?: string }) {
  const t = useTranslations('checkout')
  const prices = useShopperPrices()
  const [rule, setRule] = useState<FreeDeliveryRule | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/cart/free-delivery')
      .then(r => (r.ok ? r.json() : null))
      .then((data: FreeDeliveryRule | null) => {
        if (active && data && data.freeThreshold > 0) setRule(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  if (!rule || subtotal <= 0) return null

  const remaining = Math.max(0, Math.round((rule.freeThreshold - subtotal) * 100) / 100)
  const unlocked = remaining === 0
  const percent = unlocked ? 100 : Math.min(100, (subtotal / rule.freeThreshold) * 100)

  const bar = (
    <div className="ui-card mb-4 bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4">
      <p className="text-sm text-foreground" aria-live="polite">
        {unlocked ? (
          <span className="font-semibold text-green-700 dark:text-green-400">{t('freeShipping.unlocked')}</span>
        ) : (
          t.rich('freeShipping.remaining', {
            b: chunks => <span className="font-semibold">{chunks}</span>,
            amount: prices.money(remaining),
          })
        )}
      </p>
      <div
        role="progressbar"
        aria-label={t('freeShipping.progressLabel')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        className="mt-2 h-2 rounded-full bg-surface-secondary overflow-hidden"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${unlocked ? 'bg-green-500' : 'bg-accent-500'}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-1.5 text-xs text-foreground-muted">
        {t('freeShipping.rule', { amount: prices.money(rule.freeThreshold), weight: String(rule.weightLimitKg) })}
      </p>
    </div>
  )
  return className === undefined ? bar : <div className={className}>{bar}</div>
}
