import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

export function purchaseOrdersInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('purchaseOrders.insights.title'),
    exportName: 'Purchase orders raised',
    copy: { subject: t('purchaseOrders.insights.subject'), unit: t('purchaseOrders.insights.unit'), noun: t('purchaseOrders.insights.noun'), empty: t('purchaseOrders.insights.empty') },
    load: insightsLoader('/api/admin/purchase-orders/insights'),
    stats: seriesStats(),
    sections: [weekdaySection(), weeklySection({ title: t('purchaseOrders.insights.weekly') })],
  }
}
