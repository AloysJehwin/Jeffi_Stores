import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

export function quotationsInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('quotations.insights.title'),
    exportName: 'Quotations sent',
    copy: { subject: t('quotations.insights.title'), unit: t('quotations.insights.unit'), noun: t('quotations.insights.noun'), empty: t('quotations.insights.empty') },
    load: insightsLoader('/api/admin/quotations/insights'),
    stats: seriesStats(),
    sections: [weekdaySection(), weeklySection({ title: t('quotations.insights.weekly') })],
  }
}
