import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { pageStats } from '@/components/admin/insights-pages/stats'

export function trafficInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('traffic.insights.title'),
    copy: { subject: t('traffic.insights.subject'), unit: t('traffic.insights.unit'), noun: t('traffic.insights.noun'), empty: t('traffic.insights.empty') },
    load: insightsLoader('/api/admin/traffic/insights'),
    filter: {
      label: t('traffic.columns.page'),
      options: [
        { value: 'all', label: t('traffic.insights.allPages') },
        { value: 'product', label: t('traffic.insights.productPages') },
        { value: 'cart', label: t('traffic.columns.cart') },
        { value: 'checkout', label: t('traffic.columns.checkout') },
      ],
    },
    stats: s => pageStats(s),
    sections: [weekdaySection({ title: t('traffic.insights.byWeekday') }), weeklySection({ title: t('traffic.insights.viewsVsSessions'), half: true })],
  }
}
