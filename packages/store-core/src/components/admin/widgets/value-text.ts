'use client'

import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatValue } from '@/lib/dashboards/format'
import type { DeltaAs, Format, NumberLook, ResultSeries } from '@/lib/dashboards/types'
import { useWidgetText } from './stores'

/** Widget values in the store's currency, Jeffi's charges in rupees. */
export function useValueText() {
  const currency = useStoreConfig().region?.currency
  return (v: number | null | undefined, format: Format, look?: NumberLook) => formatValue(v, format, currency, look)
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
