'use client'

import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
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
  const fmt = useStoreFormatters()
  if (!prior) return null
  const price = fmt.money(prior.price)
  const date = prior.since ? fmt.date(prior.since, { day: 'numeric', month: 'short' }) : null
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
