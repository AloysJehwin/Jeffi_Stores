'use client'

import { createContext, useContext } from 'react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatValue } from '@/lib/dashboards/format'
import type { DeltaAs, Format, NumberLook, ResultSeries } from '@/lib/dashboards/types'
import { useWidgetText } from './stores'

/** A card's money in its source's own currency (WidgetResult.currency): an ads account's, not the store's. */
export const CardCurrency = createContext<string | undefined>(undefined)

/** Widget values in the store's currency, or the card's source's; Jeffi's charges in rupees. */
export function useValueText() {
  const store = useStoreConfig().region?.currency
  const card = useContext(CardCurrency)
  return (v: number | null | undefined, format: Format, look?: NumberLook, currency?: string) => formatValue(v, format, currency ?? card ?? store, look)
}

export function useSeriesName() {
  const text = useWidgetText()
  return (s: ResultSeries) => s.label || text.measure(s.measure)
}

/** What stands beside the arrow when it isn't the percentage: the change itself, or the value it is compared with. */
export function useDeltaText() {
  const { t } = useWidgetText()
  const valueText = useValueText()
  return (s: ResultSeries, as?: DeltaAs, look?: NumberLook): string | undefined => {
    if (!as || s.total == null || s.compareTotal == null) return undefined
    if (as === 'value') return t('fromValue', { value: valueText(s.compareTotal, s.format, look) })
    // The difference of two percentages is in points, which no format here writes.
    if (s.format === 'pct') return undefined
    const d = s.total - s.compareTotal
    return `${d > 0 ? '+' : ''}${valueText(d, s.format, look)}`
  }
}
