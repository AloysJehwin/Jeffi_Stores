import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

/** `currency` is the store's; `money` formats its amounts (whole rupees when left out, as in India). */
export const financeInsights = (t: (key: string, values?: Record<string, string>) => string, currency: string, money?: (n: number) => string): InsightsConfig => ({
  title: t('financial.insights.title'),
  exportName: 'Revenue and refunds',
  copy: { subject: t('financial.insights.title'), unit: currency, noun: money ? t('financial.abroad.insightsNoun', { currency }) : t('financial.insights.noun'), empty: t('financial.insights.empty') },
  load: insightsLoader('/api/admin/financial/insights'),
  filter: { label: t('financial.col.channel'), options: [{ value: 'all', label: t('financial.insights.allChannels') }, { value: 'online', label: t('financial.insights.onlineStore') }, { value: 'business', label: t('financial.insights.business') }, { value: 'offline', label: t('financial.insights.offline') }] },
  stats: seriesStats({ money: money ?? true }),
  sections: [weeklySection({ title: t('financial.insights.weekly'), half: false })],
})
