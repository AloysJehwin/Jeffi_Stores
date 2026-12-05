import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export const b2bCustomersInsights = (t: T): InsightsConfig => ({
  title: t('business.customers.insights.title'),
  copy: {
    subject: t('business.customers.insights.title'),
    unit: t('business.customers.insights.unit'),
    noun: t('business.customers.insights.unit'),
    empty: t('business.customers.insights.empty'),
  },
  load: insightsLoader('/api/admin/business/customers/insights'),
  stats: (s, copy) => shareStats(s, copy, [{ key: 'approved' }, { key: 'pending' }, { key: 'rejected' }]),
  sections: [weekdaySection({ title: t('business.weekdayRhythm') }), weeklySection({ title: t('business.customers.insights.weekly') })],
})
