'use client'

import { useTranslations } from 'next-intl'
import { AttentionList, PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { PageInsights } from '@/components/admin/insights'
import { useCashSaleInsights } from './cash-sale-insights'
import { Kpi, Section, Table, pct } from '@/components/admin/channels/ui'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import type { CashSaleOverview as Data } from '@/lib/overviews/cash-sale'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { CASH_SALE_ALIASES, CASH_SALE_FIELDS, CASH_SALE_SEARCH } from '@/lib/filters/fields/cash-sale'
import CashSaleOverviewSkeleton from './CashSaleOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

const MODE_COLORS = ['rgb(16 185 129)', 'rgb(59 130 246)', 'rgb(168 85 247)', 'rgb(234 179 8)', 'rgb(236 72 153)']

export default function CashSaleOverview() {
  const india = useStoreIsIndia()
  const t = useTranslations('admin.commerce')
  const insights = useCashSaleInsights()
  const [period, setPeriod] = usePeriod()
  // KPIs and charts follow the sales list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(CASH_SALE_FIELDS, { aliases: CASH_SALE_ALIASES, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/cash-sale/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="cash_sale"
        fields={CASH_SALE_FIELDS}
        aliases={CASH_SALE_ALIASES}
        search={CASH_SALE_SEARCH}
        period
        noun={t('cashSale.list.noun')}
        tab="overview"
        exportable
      />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {!data ? loading && <CashSaleOverviewSkeleton india={india} /> : <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: Data }) {
  const { money, count } = useStoreKpiFormats()
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const series: SeriesDef[] = [
    { key: 'sales', label: t('cashSale.overview.sales'), color: 'rgb(16 185 129)', kind: 'area', axis: 'money' },
    { key: 'bills', label: t('cashSale.overview.bills'), color: 'rgb(224 123 63)', kind: 'bar', axis: 'count' },
  ]
  const c = d.kpis.current
  const p = d.kpis.previous
  const peak = Math.max(1, ...d.byHour.map(h => h.amount))
  const busiest = d.byHour.reduce(
    (a, h) => (h.amount > a.amount ? h : a),
    d.byHour[0] ?? { hour: 0, amount: 0, count: 0 }
  )
  return (
    <>
      <WidgetArea area="cash_sale.overview.kpis">
        <Kpi
          label={t('cashSale.overview.salesToday')}
          value={money(d.today.sales)}
          delta={delta(d.today.sales, d.today.lastWeekSales)}
          sub={t('cashSale.overview.todaySub', { bills: count(d.today.bills) })}
          highlight
        />
        <Kpi label={t('cashSale.overview.salesInPeriod')} value={money(c.sales)} delta={delta(c.sales, p.sales)} />
        <Kpi label={t('cashSale.overview.bills')} value={count(c.bills)} delta={delta(c.bills, p.bills)} />
        <Kpi label={t('cashSale.overview.averageBill')} value={money(c.avgBill)} delta={delta(c.avgBill, p.avgBill)} />
        <Kpi
          label={t('cashSale.overview.perTradingDay')}
          value={money(c.perDay)}
          delta={delta(c.perDay, p.perDay)}
          sub={t('cashSale.overview.tradingDays', { days: count(c.tradingDays) })}
        />
        <Kpi
          label={t('cashSale.overview.unitsSold')}
          value={count(d.units.current.units)}
          delta={delta(d.units.current.units, d.units.previous.units)}
        />
        {(india || c.gst > 0 || p.gst > 0) && <Kpi label={india ? t('cashSale.overview.gstCollected') : t('invoices.abroad.taxCollected')} value={money(c.gst)} delta={delta(c.gst, p.gst)} />}
        <Kpi
          label={t('cashSale.overview.cancelled')}
          value={count(c.cancelled)}
          invert
          delta={delta(c.cancelled, p.cancelled)}
          sub={t('cashSale.overview.cancelledSub', { value: money(c.cancelledValue), rate: pct(c.cancelRate) })}
        />
      </WidgetArea>

      <WidgetArea area="cash_sale.overview.mix" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <AttentionList items={d.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
        <Section title={t('cashSale.overview.byPaymentMode')}>
          {d.byMode.length ? (
            <DonutSplit
              segments={d.byMode.map((m, i) => ({
                label: `${m.label} (${count(m.count)})`,
                value: m.amount,
                color: MODE_COLORS[i % MODE_COLORS.length],
              }))}
              centerLabel={t('cashSale.overview.sales')}
              centerValue={money(c.sales)}
            />
          ) : (
            <p className="text-sm text-foreground-muted">{t('cashSale.overview.noSales')}</p>
          )}
        </Section>
      </WidgetArea>

      <WidgetArea area="cash_sale.overview.trend" kind="blocks" cols={1}>
      <Section title={t('cashSale.overview.salesOverTime')}>
        <TrendChart points={d.series} bucket={d.bucket} series={series} ariaLabel={t('cashSale.overview.chartAria')} />
      </Section>
      </WidgetArea>

      <WidgetArea area="cash_sale.overview.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section title={india ? t('cashSale.overview.byHour') : t('cashSale.overview.abroad.byHour')}>
          <div className="flex items-end gap-0.5 h-32" role="img" aria-label={t('cashSale.overview.hourAria')}>
            {d.byHour.map(h => (
              <div
                key={h.hour}
                className="flex-1 h-full flex flex-col justify-end"
                title={t('cashSale.overview.hourTitle', { hour: String(h.hour).padStart(2, '0'), amount: money(h.amount), bills: String(h.count) })}
              >
                <div
                  className="bg-accent-500/80 rounded-t"
                  style={{ height: `${h.amount ? Math.max(2, (h.amount / peak) * 100) : 0}%` }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-foreground-muted mt-1 tabular-nums">
            <span>00</span>
            <span>06</span>
            <span>12</span>
            <span>18</span>
            <span>23</span>
          </div>
          {busiest.amount > 0 && (
            <p className="text-xs text-foreground-muted mt-2">
              {t('cashSale.overview.busiest', { hour: String(busiest.hour).padStart(2, '0'), amount: money(busiest.amount), bills: count(busiest.count) })}
            </p>
          )}
        </Section>
        <Section title={t('cashSale.overview.topItems')}>
          <Table
            rows={d.topItems}
            rowKey={r => `${r.productId}-${r.name}`}
            empty={t('cashSale.overview.noItems')}
            cols={[
              { key: 'name', wrap: true, label: t('cashSale.overview.item'), render: r => <span className="line-clamp-2" title={r.name}>{r.name}</span> },
              { key: 'units', label: t('cashSale.overview.units'), num: true, sort: r => r.units, render: r => count(r.units) },
              { key: 'bills', label: t('cashSale.overview.bills'), num: true, sort: r => r.bills, render: r => count(r.bills) },
              { key: 'amount', label: t('cashSale.overview.sales'), num: true, sort: r => r.amount, render: r => money(r.amount) },
            ]}
          />
        </Section>
      </WidgetArea>
      <p className="text-[11px] text-foreground-muted">
        {t('cashSale.overview.noCashier')}
      </p>
    </>
  )
}
