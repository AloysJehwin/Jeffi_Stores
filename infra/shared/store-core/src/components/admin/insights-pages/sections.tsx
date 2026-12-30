'use client'

import { useTranslations } from 'next-intl'
import { ThroughputLines } from '../dashboard/ThroughputLines'
import { weeklyTotals, type InsightsSeries } from '@/lib/insights/series'
import type { InsightsCopy, InsightsSection } from '../insights'

/**
 * Weekly lines for series that stack to one total: the full total solid and one part of it (conversions, failures)
 * dashed. `partIndex` counts from the end when negative. Full width by default.
 */
export function totalVsPartSection({ title, totalLabel, partLabel, partIndex, half = false }: { title: string; totalLabel: string; partLabel: string; partIndex: number; half?: boolean }): InsightsSection {
  return {
    title,
    half,
    render: (s, copy) => <TotalVsPartBody s={s} copy={copy} totalLabel={totalLabel} partLabel={partLabel} partIndex={partIndex} />,
  }
}

function TotalVsPartBody({ s, copy, totalLabel, partLabel, partIndex }: { s: InsightsSeries; copy: InsightsCopy; totalLabel: string; partLabel: string; partIndex: number }) {
  const t = useTranslations('admin.marketing')
  const i = partIndex < 0 ? s.series.length + partIndex : partIndex
  return (
    <ThroughputLines
      throughput={weeklyTotals(s.days).map(w => ({ weekStart: w.weekStart, shipped: w.total, placed: w.values[i] ?? 0 }))}
      labels={{ shipped: totalLabel, placed: partLabel }}
      ariaLabel={t('insights.weeklyAria', { subject: copy.subject.toLowerCase() })}
      emptyText={copy.empty ?? t('insights.emptyRange')}
    />
  )
}
