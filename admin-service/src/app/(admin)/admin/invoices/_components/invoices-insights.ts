import type { useTranslations } from 'next-intl'
import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesStats } from '../../_insights/stats'

export function invoicesInsights(t: ReturnType<typeof useTranslations>): InsightsConfig {
  return {
    title: t('invoices.insights.title'),
    exportName: 'Invoices issued',
    copy: { subject: t('invoices.overview.kpi.invoicedValue'), unit: 'INR', noun: t('invoices.insights.noun'), empty: t('invoices.insights.empty') },
    load: insightsLoader('/api/admin/invoices/insights'),
    filter: { label: t('invoices.insights.buyer'), options: [{ value: 'all', label: t('invoices.insights.allBuyers') }, { value: 'b2b', label: t('invoices.insights.business') }, { value: 'b2c', label: t('invoices.insights.consumers') }] },
    stats: seriesStats({ money: true }),
    sections: [weekdaySection(), weeklySection({ title: t('invoices.insights.weekly') })],
  }
}
