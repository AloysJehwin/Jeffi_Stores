import { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

const load = insightsLoader('/api/admin/reviews/insights')

export function useReviewsInsights(): InsightsConfig {
  const t = useTranslations('admin.commerce')
  return {
    title: t('reviews.insights.title'),
    // The export file keeps its English name.
    exportName: 'Reviews received',
    copy: { subject: t('reviews.insights.title'), unit: t('reviews.insights.unit'), noun: t('reviews.insights.noun'), empty: t('reviews.insights.empty') },
    load,
    filter: { label: t('reviews.insights.filter'), options: [{ value: 'all', label: t('reviews.insights.all') }, { value: 'pending', label: t('reviews.insights.pending') }, { value: 'approved', label: t('reviews.insights.approved') }, { value: 'verified', label: t('reviews.insights.verified') }] },
    stats: (s, copy) => shareStats(s, copy, [{ key: 'positive' }, { key: 'neutral' }, { key: 'critical' }]),
    sections: [weekdaySection(), weeklySection({ title: t('reviews.insights.weekly') })],
  }
}
