import { useTranslations } from 'next-intl'
import { money } from '@/components/admin/kit/core'
import { fmtMs } from '../insights/InsightsCharts'

// i18n-keys: controller.workflows.insights.duration.*
/** Durations in the Insights tab's words: 850 ms, 4.2 s, 3 min. */
export function useDuration() {
  const td = useTranslations('controller.workflows.insights.duration')
  return (ms: number | null | undefined) => fmtMs(ms == null || !Number.isFinite(ms) ? null : Math.round(ms), (unit, value) => td(unit, { value }))
}

export const rupees = (paise: number | null | undefined) => (paise == null ? '-' : money(paise / 100, 2))
export const oneDecimal = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(1))
export const secondsToMs = (s: number | null | undefined) => (s == null ? null : s * 1000)
