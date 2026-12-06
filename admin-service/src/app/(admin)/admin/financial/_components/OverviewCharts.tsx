'use client'

import { useTranslations } from 'next-intl'
import { ChartCard, TrendLines, num, type Granularity, type Line, type OutflowSegment, type RankedItem, type TrendPoint } from '@/components/admin/kit/charts'
import { DonutSplit, RankedBars } from '@/components/admin/dashboard/Charts'

// Finance-specific chart cards. The generic cards live in components/admin/kit/charts.tsx.
export { KeyedTrendCard, MixDonutCard } from '@/components/admin/kit/charts'
export type { Granularity, OutflowSegment, RankedItem, TrendPoint } from '@/components/admin/kit/charts'

const CASH_IN = 'rgb(16 185 129)'
const CASH_OUT = 'rgb(239 68 68)'
const CASH_NET = 'rgb(59 130 246)'

export function CashflowTrendCard({ data, granularity }: { data: TrendPoint[]; granularity: Granularity }) {
  const t = useTranslations('admin.commerce')
  const lines: Line[] = [
    { key: 'in', label: t('financial.kpi.inflow'), color: CASH_IN, points: data.map(d => num(d, 'cash_in')) },
    { key: 'out', label: t('financial.kpi.outflow'), color: CASH_OUT, points: data.map(d => num(d, 'cash_out')) },
    { key: 'net', label: t('financial.col.net'), color: CASH_NET, points: data.map(d => num(d, 'net')) },
  ]
  return (
    // i18n-keys: admin.commerce.financial.chart.cashflowHint.*
    <ChartCard title={t('financial.section.cashFlow')} hint={t(`financial.chart.cashflowHint.${granularity}`)}>
      <TrendLines
        months={data.map(d => d.label)}
        lines={lines}
        granularity={granularity}
        ariaLabel={t('financial.chart.cashflowAria')}
      />
    </ChartCard>
  )
}

export function RevenueExpenseCard({ data, granularity }: { data: TrendPoint[]; granularity: Granularity }) {
  const t = useTranslations('admin.commerce')
  const lines: Line[] = [
    { key: 'rev', label: t('financial.col.sales'), color: CASH_IN, points: data.map(d => num(d, 'revenue')) },
    { key: 'gp', label: t('financial.col.grossProfit'), color: CASH_NET, points: data.map(d => num(d, 'revenue') - num(d, 'cogs')) },
    { key: 'cogs', label: t('financial.chart.costOfGoods'), color: 'rgb(234 179 8)', points: data.map(d => num(d, 'cogs')) },
    { key: 'exp', label: t('financial.chart.supplierPayments'), color: CASH_OUT, points: data.map(d => num(d, 'supplier_payments')) },
  ]
  return (
    // i18n-keys: admin.commerce.financial.chart.expenseHint.*
    <ChartCard title={t('financial.section.revenueVsExpenses')} hint={t(`financial.chart.expenseHint.${granularity}`)}>
      <TrendLines
        months={data.map(d => d.label)}
        lines={lines}
        granularity={granularity}
        ariaLabel={t('financial.chart.expenseAria')}
      />
    </ChartCard>
  )
}

export function OutflowDonutCard({ segments, total }: { segments: OutflowSegment[]; total: string }) {
  const t = useTranslations('admin.commerce')
  return (
    <ChartCard title={t('financial.section.outflowComposition')} hint={t('financial.chart.whereCashWent')}>
      <DonutSplit segments={segments} centerValue={total} centerLabel={t('financial.chart.totalOutflow')} />
    </ChartCard>
  )
}

export function TopPayablesCard({ items }: { items: RankedItem[] }) {
  const t = useTranslations('admin.commerce')
  return (
    <ChartCard title={t('financial.chart.topPayables')} hint={t('financial.chart.highestFirst')}>
      <RankedBars items={items} barClass="bg-red-500/70" />
    </ChartCard>
  )
}

