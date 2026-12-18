'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatMoney } from '@jeffi/i18n'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'

/** The prior price (rule 4(13)) shown next to a reduced price. Render it only where a reduction is shown. */
export default function PriorPriceNote({
  prior,
  compact = false,
  className = '',
}: {
  prior: ShownPrior | null | undefined
  compact?: boolean
  className?: string
}) {
  const t = useTranslations('common.priorPrice')
  const locale = useLocale()
  if (!prior) return null
  const price = formatMoney(prior.price)
  const date = prior.since ? formatDate(prior.since, locale, { day: 'numeric', month: 'short' }) : null
  const full = date ? t('since', { date, price }) : t('label', { price })
  if (compact) {
    return (
      <p className={`text-[11px] sm:text-[10px] text-foreground-muted leading-tight ${className}`} title={full} data-prior-price>
        {date ? t('shortSince', { date, price }) : t('short', { price })}
      </p>
    )
  }
  return (
    <p className={`text-xs text-foreground-muted ${className}`} data-prior-price>
      {full}
    </p>
  )
}
