'use client'

import { useTranslations } from 'next-intl'
import { changeStr } from '@/components/admin/kit/format'

export interface DeltaChipProps {
  /** Percent change; null/undefined renders a neutral dash. */
  value: number | null | undefined
  /** Lower is better (returns, RTO): flips the colour. */
  invert?: boolean
  className?: string
}

/** 11px pill: up green, down red, flat/unknown neutral. */
export function DeltaChip({ value, invert = false, className = '' }: DeltaChipProps) {
  const t = useTranslations('admin.kit')
  const known = value != null && isFinite(value)
  const v = known ? (value as number) : 0
  const dir = !known || Math.abs(v) < 0.05 ? 0 : v > 0 ? 1 : -1
  const good = dir === 0 ? null : invert ? dir < 0 : dir > 0
  const tone =
    good == null
      ? 'bg-surface-secondary text-foreground-muted'
      : good
        ? 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-400'
        : 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400'
  const size = changeStr(Math.abs(v))
  const text = !known ? '–' : `${dir > 0 ? '↑ ' : dir < 0 ? '↓ ' : ''}${size}`
  const label = !known ? t('dashboard.delta.noData') : dir === 0 ? t('dashboard.delta.flat') : dir > 0 ? t('dashboard.delta.up', { value: size.slice(0, -1) }) : t('dashboard.delta.down', { value: size.slice(0, -1) })
  return (
    <span role="status" aria-label={label} data-tone={good == null ? 'neutral' : good ? 'good' : 'bad'} className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${tone} ${className}`}>
      {text}
    </span>
  )
}
