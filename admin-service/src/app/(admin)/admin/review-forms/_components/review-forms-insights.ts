import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export function reviewFormsInsights(t: T): InsightsConfig {
  const title = t('reviewForms.insights.title')
  const unit = t('reviewForms.insights.unit')
  return {
    title,
    // The exported file and report keep the English name: file names are reduced to ASCII.
    exportName: 'Review form responses',
    copy: { subject: title, unit, noun: unit, empty: t('reviewForms.insights.empty') },
    load: insightsLoader('/api/admin/review-forms/insights'),
    stats: (s, copy) => shareStats(s, copy, [{ key: 'approved' }, { key: 'pending' }, { key: 'rejected' }]),
    sections: [weekdaySection({ title: t('reviewForms.insights.weekday') }), weeklySection({ title: t('reviewForms.insights.weekly') })],
  }
}
