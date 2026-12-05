import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

export const financeInsights = (t: (key: string) => string): InsightsConfig => ({
  title: t('financial.insights.title'),
  exportName: 'Revenue and refunds',
  copy: { subject: t('financial.insights.title'), unit: 'INR', noun: t('financial.insights.noun'), empty: t('financial.insights.empty') },
  load: insightsLoader('/api/admin/financial/insights'),
  filter: { label: t('financial.col.channel'), options: [{ value: 'all', label: t('financial.insights.allChannels') }, { value: 'online', label: t('financial.insights.onlineStore') }, { value: 'business', label: t('financial.insights.business') }, { value: 'offline', label: t('financial.insights.offline') }] },
  stats: seriesStats({ money: true }),
  sections: [weeklySection({ title: t('financial.insights.weekly'), half: false })],
})
