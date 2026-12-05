import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

export function shelvingInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('shelving.insights.title'),
    // The export file keeps its English name.
    exportName: 'Shelf movements',
    copy: {
      subject: t('shelving.insights.title'),
      unit: t('shelving.insights.unit'),
      noun: t('shelving.insights.noun'),
      empty: t('shelving.insights.empty'),
    },
    load: insightsLoader('/api/admin/shelving/insights'),
    stats: (s, copy) => shareStats(s, copy, [{ key: 'added' }, { key: 'removed' }]),
    sections: [weekdaySection(), weeklySection({ title: t('shelving.insights.weekly') })],
  }
}
