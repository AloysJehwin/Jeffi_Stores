import { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

const load = insightsLoader('/api/admin/cash-sale/insights')

export function useCashSaleInsights(): InsightsConfig {
  const t = useTranslations('admin.commerce')
  return {
    title: t('cashSale.insights.title'),
    // The export file keeps its English name.
    exportName: 'Cash sales',
    copy: { subject: t('cashSale.insights.title'), unit: t('cashSale.insights.unit'), noun: t('cashSale.insights.noun'), empty: t('cashSale.insights.empty') },
    load,
    stats: seriesStats(),
    sections: [weekdaySection(), weeklySection({ title: t('cashSale.insights.weekly') })],
  }
}
