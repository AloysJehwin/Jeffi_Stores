import { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

const load = insightsLoader('/api/admin/subscriptions/insights')

export function useSubscriptionsInsights(): InsightsConfig {
  const t = useTranslations('admin.commerce')
  return {
    title: t('subscriptions.insights.title'),
    // The export file keeps its English name.
    exportName: 'Subscriptions started',
    copy: { subject: t('subscriptions.insights.title'), unit: t('subscriptions.insights.unit'), noun: t('subscriptions.insights.noun'), empty: t('subscriptions.insights.empty') },
    load,
    filter: { label: t('subscriptions.insights.billing'), options: [{ value: 'all', label: t('subscriptions.insights.allBilling') }, { value: 'razorpay', label: 'Razorpay' }, { value: 'phonepe', label: 'PhonePe Autopay' }] },
    stats: seriesStats(),
    sections: [weekdaySection(), weeklySection({ title: t('subscriptions.insights.weekly') })],
  }
}
