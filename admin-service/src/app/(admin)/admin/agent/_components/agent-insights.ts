import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { pageStats } from '@/components/admin/insights-pages/stats'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

export function agentInsights(t: T): InsightsConfig {
  return {
    title: t('agent.insights.title'),
    // The exported file and report keep the English name: file names are reduced to ASCII.
    exportName: 'Agent activity',
    copy: { subject: t('agent.insights.subject'), unit: t('agent.insights.unit'), noun: t('agent.insights.noun'), empty: t('agent.insights.empty') },
    load: insightsLoader('/api/admin/agent/insights'),
    stats: s => pageStats(s),
    sections: [weekdaySection({ title: t('agent.insights.byWeekday') }), weeklySection({ title: t('agent.insights.weekly'), half: true })],
  }
}
