'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { invoicesInsights } from './invoices-insights'
import { useSearchParams } from 'next/navigation'
import { INVOICE_ALIASES, INVOICE_FIELDS, INVOICE_SEARCH } from '@jeffi/list-filters/fields'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { AttentionList, PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { Badge, Kpi, Section, Table, count, money, pct } from '@/components/admin/channels/ui'
import { DonutSplit, RankedBars, TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { MAX_SPAN_DAYS, delta } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import type { InvoiceOverview } from '@/lib/overviews/invoices'
import InvoicesOverviewSkeleton from './InvoicesOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// Series labels are catalog keys, translated at render.
const SERIES: SeriesDef[] = [
  { key: 'value', label: 'value', color: 'rgb(16 185 129)', kind: 'area', axis: 'money' },
  { key: 'invoices', label: 'invoices', color: 'rgb(224 123 63)', kind: 'bar', axis: 'count' },
  { key: 'gst', label: 'gst', color: 'rgb(59 130 246)', kind: 'line', axis: 'money', on: false },
]

// Order source -> catalog key.
const SOURCE_KEY: Record<string, string> = {
  online: 'online',
  offline: 'offline',
  business: 'businessB2b',
  cash_sale: 'cashSale',
}
const AGING_TONE = ['bg-green-500', 'bg-amber-500', 'bg-orange-500', 'bg-red-500']

export default function InvoicesOverview() {
  const t = useTranslations('admin.commerce')
  const [period, setPeriod] = usePeriod()
  const sp = useSearchParams()
  // KPIs and charts follow the list's filters; the PeriodBar owns from / to (the invoice date).
  const filters = useFilterQuery(INVOICE_FIELDS, { aliases: INVOICE_ALIASES, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<InvoiceOverview>(
    `/api/admin/invoices/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const clamped = !!sp.get('from') && sp.get('from') !== period.from

  return (
    <div className="space-y-5">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={invoicesInsights(t)} />} />
      <ListFilters
        entity="invoices"
        fields={INVOICE_FIELDS}
        aliases={INVOICE_ALIASES}
        search={INVOICE_SEARCH}
        period
        noun={t('invoices.noun')}
        tab="overview"
      />
      {clamped && (
        <p className="text-xs text-foreground-muted">
          {t('invoices.overview.clamped', { days: MAX_SPAN_DAYS, from: period.from, to: period.to })}
        </p>
      )}
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {!data ? loading && <InvoicesOverviewSkeleton /> : <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: InvoiceOverview }) {
  const t = useTranslations('admin.commerce')
  // i18n-keys: admin.commerce.invoices.overview.series.*
  const series = SERIES.map(s => ({ ...s, label: t(`invoices.overview.series.${s.label}`) }))
  const c = d.kpis.current
  const p = d.kpis.previous
  const collected = c.paidValue + c.unpaidValue ? c.paidValue / (c.paidValue + c.unpaidValue) : null
  return (
    <>
      <WidgetArea area="invoices.overview.kpis">
        <Kpi label={t('invoices.overview.kpi.invoicedValue')} value={money(c.value)} delta={delta(c.value, p.value)} highlight />
        <Kpi
          label={t('invoices.noun')}
          value={count(c.invoices)}
          delta={delta(c.invoices, p.invoices)}
          sub={t('invoices.overview.sub.customers', { count: c.customers, shown: count(c.customers) })}
        />
        <Kpi
          label={t('invoices.overview.kpi.gstCollected')}
          value={money(c.gst)}
          delta={delta(c.gst, p.gst)}
          sub={t('invoices.overview.sub.onTaxable', { amount: money(c.taxable) })}
        />
        <Kpi label={t('invoices.overview.kpi.averageInvoice')} value={money(c.avgInvoice)} delta={delta(c.avgInvoice, p.avgInvoice)} />
        <Kpi label={t('invoices.overview.kpi.paid')} value={money(c.paidValue)} sub={t('invoices.overview.sub.paid', { count: c.paid, shown: count(c.paid), pct: pct(collected) })} />
        <Kpi
          label={t('invoices.overview.kpi.unpaid')}
          value={money(c.unpaidValue)}
          delta={delta(c.unpaidValue, p.unpaidValue)}
          invert
          sub={t('invoices.overview.sub.invoices', { count: c.unpaid, shown: count(c.unpaid) })}
        />
        <Kpi
          label={t('invoices.overview.kpi.outstanding')}
          value={money(d.outstanding.total)}
          sub={t('invoices.overview.sub.outstanding', { count: d.outstanding.count, shown: count(d.outstanding.count), amount: money(d.outstanding.overdue) })}
        />
        <Kpi
          label={t('invoices.overview.kpi.eInvoiceCoverage')}
          value={pct(c.eInvoiceCoverage)}
          sub={c.b2b ? t('invoices.overview.sub.coverage', { count: c.b2b, withIrn: count(c.b2bIrn), total: count(c.b2b) }) : t('invoices.overview.sub.noB2b')}
        />
        <Kpi label={t('invoices.overview.kpi.refunded')} value={money(c.refundedValue)} invert delta={delta(c.refundedValue, p.refundedValue)} />
        <Kpi label={t('invoices.overview.kpi.voided')} value={count(c.voided)} invert delta={delta(c.voided, p.voided)} />
      </WidgetArea>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <AttentionList items={d.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
        <Section title={t('invoices.overview.unpaidByAge')}>
          <div className="space-y-3">
            {d.outstanding.aging.map((b, i) => {
              const share = d.outstanding.total ? b.amount / d.outstanding.total : 0
              return (
                <div key={b.key}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-foreground">{b.label}</span>
                    <span className="text-foreground-muted tabular-nums">
                      {money(b.amount)} ({count(b.count)})
                    </span>
                  </div>
                  <div className="h-1.5 bg-surface-secondary rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${AGING_TONE[i]}`}
                      style={{ width: `${Math.round(share * 100)}%` }}
                    />
                  </div>
                </div>
              )
            })}
            <p className="text-[11px] text-foreground-muted">
              {t('invoices.overview.agingNote')}
            </p>
          </div>
        </Section>
      </div>

      <WidgetArea area="invoices.overview.trend" kind="blocks" cols={1}>
      <Section title={t('invoices.overview.overTime')}>
        <TrendChart
          points={d.series}
          bucket={d.bucket}
          series={series}
          ariaLabel={t('invoices.overview.chartAria')}
        />
      </Section>
      </WidgetArea>

      <WidgetArea area="invoices.overview.charts" kind="blocks" cols={3} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Section title={t('invoices.overview.paidVsUnpaid')}>
          <DonutSplit
            segments={[
              { label: t('invoices.overview.kpi.paid'), value: c.paidValue, color: 'rgb(16 185 129)' },
              { label: t('invoices.overview.kpi.unpaid'), value: c.unpaidValue, color: 'rgb(234 179 8)' },
              { label: t('invoices.overview.kpi.refunded'), value: c.refundedValue, color: 'rgb(239 68 68)' },
            ]}
            centerLabel={t('invoices.overview.series.value')}
            centerValue={money(c.value)}
          />
        </Section>
        <Section title={t('invoices.overview.byChannel')}>
          <RankedBars
            items={d.bySource.map(s => ({
              // i18n-keys: admin.commerce.invoices.source.*
              name: SOURCE_KEY[s.source] ? t(`invoices.source.${SOURCE_KEY[s.source]}`) : s.source,
              value: s.amount,
              sub: `${money(s.amount)} (${count(s.count)})`,
            }))}
          />
        </Section>
        <Section title={t('invoices.overview.byGstRate')}>
          <Table
            rows={d.byRate}
            rowKey={r => String(r.rate)}
            empty={t('invoices.overview.noLines')}
            cols={[
              {
                key: 'rate',
                label: t('invoices.overview.rate'),
                render: r => (r.rate == null ? <Badge tone="amber">{t('invoices.overview.notSet')}</Badge> : `${r.rate}%`),
              },
              { key: 'taxable', label: t('invoices.modal.taxable'), num: true, render: r => money(r.taxable) },
              { key: 'gst', label: 'GST', num: true, render: r => money(r.gst) },
            ]}
          />
        </Section>
      </WidgetArea>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Section title={t('invoices.overview.oldestUnpaid')}>
          <Table
            rows={d.oldestUnpaid}
            rowKey={r => r.id}
            empty={t('invoices.overview.noUnpaid')}
            cols={[
              {
                key: 'number',
                label: t('invoices.overview.invoice'),
                render: r => (
                  <Link href={ap(r.href)} className="text-accent-500 hover:underline">
                    {r.number}
                  </Link>
                ),
              },
              { key: 'customer', label: t('invoices.cols.customer'), hideUnder: 'sm', wrap: true, render: r => r.customer },
              {
                key: 'days',
                label: t('invoices.overview.age'),
                num: true,
                render: r => <Badge tone={r.days > 60 ? 'red' : r.days > 30 ? 'amber' : 'muted'}>{t('invoices.overview.daysShort', { days: r.days })}</Badge>,
              },
              { key: 'amount', label: t('invoices.cols.amount'), num: true, render: r => money(r.amount) },
            ]}
          />
        </Section>
        <Section title={t('invoices.overview.topCustomers')}>
          <Table
            rows={d.topCustomers}
            rowKey={r => r.name}
            empty={t('invoices.overview.noInvoices')}
            cols={[
              { key: 'name', label: t('invoices.cols.customer'), wrap: true, render: r => r.name },
              { key: 'count', label: t('invoices.noun'), num: true, hideUnder: 'sm', render: r => count(r.count) },
              { key: 'amount', label: t('invoices.overview.value'), num: true, render: r => money(r.amount) },
              {
                key: 'unpaid',
                label: t('invoices.overview.kpi.unpaid'),
                num: true,
                render: r =>
                  r.unpaid ? <span className="text-amber-600 dark:text-amber-400">{money(r.unpaid)}</span> : '-',
              },
            ]}
          />
        </Section>
      </div>
    </>
  )
}
