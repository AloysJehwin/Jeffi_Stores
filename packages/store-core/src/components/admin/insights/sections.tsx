'use client'

import { useTranslations } from 'next-intl'
import { WeekdayRhythm } from '../dashboard/WeekdayRhythm'
import { ThroughputLines } from '../dashboard/ThroughputLines'
import { weekdayAverages, weeklyTotals } from '@/lib/insights/series'
import type { InsightsCopy, InsightsSection } from './InsightsDrawer'
import type { InsightsSeries } from '@/lib/insights/series'

interface SectionOpts {
  title?: string
  half?: boolean
  empty?: string
}

/** Average daily total per weekday (elapsed days only), peak day in accent. Half width by default. */
export function weekdaySection({ title, half = true, empty }: SectionOpts = {}): InsightsSection {
  return {
    title: title ?? 'Weekday rhythm',
    titleWord: title === undefined ? { key: 'weekdayRhythm' } : undefined,
    half,
    render: (s, copy) => <WeekdayBody s={s} copy={copy} empty={empty} />,
  }
}

type BodyProps = { s: InsightsSeries; copy: InsightsCopy; empty?: string }

function WeekdayBody({ s, copy, empty }: BodyProps) {
  const t = useTranslations('admin.marketing')
  return <WeekdayRhythm weekday={weekdayAverages(s.days, s.today)} unit={copy.unit} emptyText={empty ?? copy.empty ?? t('insights.emptyRange')} />
}

/**
 * Weekly totals as lines: one series draws one line, two draw the first solid and the second dashed, more than two
 * draw their stacked total. Full width by default.
 */
export function weeklySection({ title, half = false, empty }: SectionOpts = {}): InsightsSection {
  return {
    title: title ?? 'Weekly',
    titleWord: title === undefined ? { key: 'weekly' } : undefined,
    half,
    render: (s, copy) => <WeeklyBody s={s} copy={copy} empty={empty} />,
  }
}

function WeeklyBody({ s, copy, empty }: BodyProps) {
  const t = useTranslations('admin.marketing')
  const two = s.series.length === 2
  const first = s.series.length === 1 || two ? s.series[0].label : t('insights.total')
  const weeks = weeklyTotals(s.days).map(w => ({ weekStart: w.weekStart, shipped: s.series.length > 2 ? w.total : w.values[0] ?? 0, placed: two ? w.values[1] ?? 0 : 0 }))
  return (
    <ThroughputLines
      throughput={weeks}
      labels={{ shipped: first, placed: two ? s.series[1].label : null }}
      ariaLabel={t('insights.weeklyAria', { subject: copy.subject.toLowerCase() })}
      emptyText={empty ?? copy.empty ?? t('insights.emptyRange')}
    />
  )
}
