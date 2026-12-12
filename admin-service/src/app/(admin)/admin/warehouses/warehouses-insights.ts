import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

export function warehousesInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('insights.title'),
    // The export file keeps its English name.
    exportName: 'Warehouse assignments',
    copy: {
      subject: t('insights.title'),
      unit: t('insights.unit'),
      noun: t('insights.noun'),
      empty: t('insights.empty'),
    },
    load: insightsLoader('/api/admin/warehouses/insights'),
    stats: (s, copy) => shareStats(s, copy, [{ key: 'auto' }, { key: 'manual' }]),
    sections: [weekdaySection(), weeklySection({ title: t('insights.weekly') })],
  }
}
