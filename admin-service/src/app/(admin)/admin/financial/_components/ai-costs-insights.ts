import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { seriesSums } from '@/components/admin/insights-pages/stats'
import { fmtLong, nf } from '@/components/admin/dashboard/viz'
import { currencySymbol, formatNumber } from '@jeffi/i18n'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'

// AI calls are Jeffi's charge, in rupees for every store.
const sign = currencySymbol(PLATFORM_CURRENCY)
const rupees = (n: number) => `${sign}${formatNumber(n, { maximumFractionDigits: 2 })}`

export const aiCostsInsights = (t: (key: string, values?: Record<string, number>) => string): InsightsConfig => ({
  title: t('financial.kpi.aiSpend'),
  exportName: 'AI spend',
  copy: { subject: t('financial.kpi.aiSpend'), unit: t('financial.aiInsights.unit'), noun: t('financial.aiInsights.noun'), empty: t('financial.aiInsights.empty') },
  load: insightsLoader('/api/admin/financial/ai-costs/insights'),
  stats: s => {
    const sums = seriesSums(s)
    const total = sums.reduce((n, x) => n + x.total, 0)
    const top = [...sums].sort((a, b) => b.total - a.total)[0]
    const b = s.totals.busiestDay
    return [
      { label: t('financial.aiInsights.weekSpend', { weeks: s.weeks }), value: rupees(total), accent: true },
      { label: t('financial.aiInsights.topCapability'), value: top && top.total > 0 ? top.label : '–', sub: top && top.total > 0 ? rupees(top.total) : undefined },
      { label: t('financial.aiInsights.busiestDay'), value: b ? `${sign}${nf(Math.round(b.count))}` : '–', sub: b ? fmtLong(b.date) : undefined },
    ]
  },
  sections: [weekdaySection({ title: t('financial.aiInsights.weekday') }), weeklySection({ title: t('financial.aiInsights.weekly'), half: true })],
})
