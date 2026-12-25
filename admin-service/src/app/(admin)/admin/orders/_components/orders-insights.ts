import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

/** `t` is a translator scoped to admin.commerce; abroad (`india` false) there is no cash on delivery. */
export const ordersInsights = (t: (key: string) => string, india = true): InsightsConfig => ({
  title: t('orders.insights.title'),
  exportName: 'Orders placed',
  copy: { subject: t('orders.insights.title'), unit: t('orders.insights.unit'), noun: t('orders.insights.noun'), empty: t('orders.insights.empty') },
  load: insightsLoader('/api/admin/orders/insights'),
  filter: {
    label: t('orders.insights.channel'),
    options: [
      { value: 'all', label: t('orders.insights.allChannels') },
      { value: 'online', label: t('orders.insights.onlineStore') },
      { value: 'cod', label: t('orders.insights.cod') },
      { value: 'business', label: t('orders.insights.business') },
    ].filter(o => india || o.value !== 'cod'),
  },
  stats: seriesStats(),
  sections: [weekdaySection(), weeklySection({ title: t('orders.insights.weekly') })],
})
