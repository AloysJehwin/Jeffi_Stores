import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { shareStats } from '@admin/app/(admin)/admin/_insights/stats'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export function programsInsights(t: T): InsightsConfig {
  const title = t('programs.insights.title')
  const unit = t('programs.insights.unit')
  return {
    title,
    // The exported file and report keep the English name: file names are reduced to ASCII.
    exportName: 'Program activity',
    copy: { subject: title, unit, noun: unit, empty: t('programs.insights.empty') },
    load: insightsLoader('/api/admin/customer-programs/insights'),
    filter: {
      label: t('programs.insights.filter'),
      options: [
        { value: 'loyalty', label: t('programs.insights.loyalty') },
        { value: 'referrals', label: t('programs.insights.referrals') },
      ],
    },
    stats: (s, copy) => shareStats(s, copy, [{ key: 'earned' }, { key: 'redeemed' }, { key: 'reversed' }, { key: 'joined' }, { key: 'rewarded' }]),
    sections: [weekdaySection({ title: t('programs.insights.weekday') }), weeklySection({ title: t('programs.insights.weekly') })],
  }
}
