import { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

const load = insightsLoader('/api/admin/returns/insights')

export function useReturnsInsights(): InsightsConfig {
  const t = useTranslations('admin.commerce')
  return {
    title: t('returns.insights.title'),
    // The export file keeps its English name.
    exportName: 'Return requests',
    copy: { subject: t('returns.insights.title'), unit: t('returns.insights.unit'), noun: t('returns.insights.noun'), empty: t('returns.insights.empty') },
    load,
    stats: seriesStats(),
    sections: [weekdaySection(), weeklySection({ title: t('returns.insights.weekly') })],
  }
}
