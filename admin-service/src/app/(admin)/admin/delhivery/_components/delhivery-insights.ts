import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

type T = (key: string) => string

export const pickupStatusWord = (t: T, status: string) =>
  status === 'pending'
    ? t('delhivery.status.pending')
    : status === 'picked_up'
      ? t('delhivery.status.pickedUp')
      : status === 'failed'
        ? t('delhivery.status.failed')
        : status === 'rescheduled'
          ? t('delhivery.status.rescheduled')
          : status.replace(/_/g, ' ')

export const delhiveryInsights = (t: T): InsightsConfig => ({
  title: t('delhivery.insights.title'),
  exportName: 'Delhivery shipments',
  copy: { subject: t('delhivery.insights.subject'), unit: t('delhivery.insights.unit'), noun: t('delhivery.insights.unit'), empty: t('delhivery.insights.empty') },
  load: insightsLoader('/api/admin/delhivery/insights'),
  filter: {
    label: t('delhivery.insights.status'),
    options: [
      { value: 'all', label: t('delhivery.insights.all') },
      { value: 'in_transit', label: t('delhivery.insights.inTransit') },
      { value: 'delivered', label: t('delhivery.insights.delivered') },
      { value: 'rto', label: t('delhivery.insights.rto') },
    ],
  },
  stats: (s, copy) => shareStats(s, copy, [{ key: 'delivered' }, { key: 'in_transit' }, { key: 'rto' }]),
  sections: [weekdaySection(), weeklySection({ title: t('delhivery.insights.weekly') })],
})
