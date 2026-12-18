import { useTranslations } from 'use-intl'
import { Text } from '../../ui'
import { calendarDate, inr } from '../../lib/format'
import type { ShownPrior } from '../../lib/prior-price'

/** The prior price's words, for a Text or a screen-reader label; null when it is unknown. */
export function usePriorText(): (prior: ShownPrior | null | undefined, compact?: boolean) => string | null {
  const t = useTranslations('common.priorPrice')
  return (prior, compact = false) => {
    if (!prior) return null
    const price = `₹${inr(prior.price)}`
    const date = prior.since ? calendarDate(new Date(prior.since), { day: 'numeric', month: 'short' }) : null
    if (compact) return date ? t('shortSince', { date, price }) : t('short', { price })
    return date ? t('since', { date, price }) : t('label', { price })
  }
}

/** The prior price (rule 4(13)) under a reduced price; nothing when it is unknown. */
export default function PriorPriceText({ prior, compact = false, className = '' }: { prior: ShownPrior | null | undefined; compact?: boolean; className?: string }) {
  const text = usePriorText()(prior, compact)
  if (!text) return null
  return (
    <Text className={`${compact ? 'text-[11px]' : 'text-xs'} leading-tight text-foreground-muted ${className}`} numberOfLines={compact ? 1 : 2}>
      {text}
    </Text>
  )
}
