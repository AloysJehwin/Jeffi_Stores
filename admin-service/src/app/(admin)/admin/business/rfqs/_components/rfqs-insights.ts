import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export const rfqsInsights = (t: T): InsightsConfig => ({
  title: t('business.rfqs.insights.title'),
  copy: {
    subject: t('business.rfqs.insights.title'),
    unit: t('business.rfqs.noun'),
    noun: t('business.rfqs.noun'),
    empty: t('business.rfqs.insights.empty'),
  },
  load: insightsLoader('/api/admin/business/rfqs/insights'),
  stats: (s, copy) => shareStats(s, copy, [{ key: 'converted' }, { key: 'pending' }, { key: 'rejected' }]),
  sections: [weekdaySection({ title: t('business.weekdayRhythm') }), weeklySection({ title: t('business.rfqs.insights.weekly') })],
})
