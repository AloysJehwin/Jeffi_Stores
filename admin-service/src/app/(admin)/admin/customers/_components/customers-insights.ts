import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export const customersInsights = (t: T): InsightsConfig => ({
  title: t('customers.insights.title'),
  copy: {
    subject: t('customers.insights.subject'),
    unit: t('customers.insights.unit'),
    noun: t('customers.insights.noun'),
    empty: t('customers.insights.empty'),
  },
  load: insightsLoader('/api/admin/customers/insights'),
  filter: {
    label: t('customers.insights.method'),
    options: [
      { value: 'all', label: t('customers.insights.allMethods') },
      { value: 'email', label: t('customers.field.email') },
      { value: 'google', label: 'Google' },
    ],
  },
  stats: (s, copy) => shareStats(s, copy, [{ key: 'accounts' }, { key: 'guests' }]),
  sections: [weekdaySection({ title: t('customers.insights.weekday') }), weeklySection({ title: t('customers.insights.weekly') })],
})
