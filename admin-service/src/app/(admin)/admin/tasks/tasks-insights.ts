import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { pageStats } from '@/components/admin/insights-pages/stats'

export function tasksInsights(t: ReturnType<typeof useTranslations<'admin.customers'>>): InsightsConfig {
  return {
    title: t('tasks.insights.title'),
    copy: { subject: t('tasks.insights.subject'), unit: t('tasks.insights.unit'), noun: t('tasks.insights.noun'), empty: t('tasks.insights.empty') },
    load: insightsLoader('/api/admin/tasks/insights'),
    filter: {
      label: t('tasks.insights.priority'),
      options: [
        { value: 'all', label: t('tasks.insights.allPriorities') },
        { value: 'urgent', label: t('tasks.insights.priorities.urgent') },
        { value: 'high', label: t('tasks.insights.priorities.high') },
        { value: 'medium', label: t('tasks.insights.priorities.medium') },
        { value: 'low', label: t('tasks.insights.priorities.low') },
      ],
    },
    stats: s => pageStats(s, { rate: { label: t('tasks.insights.completionRatio'), of: 1, over: 0 } }),
    sections: [weekdaySection({ title: t('tasks.insights.weekday') }), weeklySection({ title: t('tasks.insights.weekly'), half: true })],
  }
}
