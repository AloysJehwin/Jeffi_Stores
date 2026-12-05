import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { pageStats } from '@/components/admin/insights-pages/stats'

/** `t` is admin.core. */
export function auditInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('audit.insights.title'),
    copy: { subject: t('audit.insights.subject'), unit: t('audit.insights.unit'), noun: t('audit.insights.noun'), empty: t('audit.insights.empty') },
    load: insightsLoader('/api/admin/audit/insights'),
    filter: {
      label: t('audit.insights.filter'),
      options: [
        { value: 'all', label: t('audit.insights.all') },
        { value: 'risky', label: t('audit.insights.risky') },
        { value: 'create', label: t('audit.insights.creates') },
        { value: 'update', label: t('audit.insights.updates') },
      ],
    },
    stats: s => pageStats(s),
    sections: [weekdaySection({ title: t('audit.insights.weekday') }), weeklySection({ title: t('audit.insights.weekly'), half: true })],
  }
}
