import { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

const load = insightsLoader('/api/admin/replacements/insights')

export function useReplacementsInsights(): InsightsConfig {
  const t = useTranslations('admin.commerce')
  return {
    title: t('replacements.insights.title'),
    // The export file keeps its English name.
    exportName: 'Replacement requests',
    copy: { subject: t('replacements.insights.title'), unit: t('replacements.insights.unit'), noun: t('replacements.insights.noun'), empty: t('replacements.insights.empty') },
    load,
    stats: seriesStats(),
    sections: [weekdaySection(), weeklySection({ title: t('replacements.insights.weekly') })],
  }
}
