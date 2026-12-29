import { useTranslations } from 'next-intl'
import { money } from '@/components/admin/kit/core'
import { fmtMs } from '../insights/InsightsCharts'

// i18n-keys: controller.workflows.insights.duration.*
/** Durations in the Insights tab's words: 850 ms, 4.2 s, 3 min. */
export function useDuration() {
  const td = useTranslations('controller.workflows.insights.duration')
  return (ms: number | null | undefined) => fmtMs(ms == null || !Number.isFinite(ms) ? null : Math.round(ms), (unit, value) => td(unit, { value }))
}

/** Waits run from seconds to days: 45s, 12m, 3.5h, 2.1d. */
export function useWaitTime() {
  const td = useTranslations('controller.workflows.insights.duration')
  return (ms: number | null | undefined) => {
    if (ms == null || !Number.isFinite(ms)) return '-'
    if (ms < 3_600_000) return fmtMs(Math.round(ms), (unit, value) => td(unit, { value }))
    const hours = ms / 3_600_000
    return hours < 48 ? td('hours', { value: hours.toFixed(1) }) : td('days', { value: (hours / 24).toFixed(1) })
  }
}

export const rupees = (paise: number | null | undefined) => (paise == null ? '-' : money(paise / 100, 2))
export const oneDecimal = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(1))
export const secondsToMs = (s: number | null | undefined) => (s == null ? null : s * 1000)
