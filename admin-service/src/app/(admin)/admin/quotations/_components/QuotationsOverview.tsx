'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { quotationsInsights } from './quotations-insights'
import { useSearchParams } from 'next/navigation'
import { QUOTATION_ALIASES, QUOTATION_FIELDS, QUOTATION_SEARCH } from '@jeffi/list-filters/fields'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { AttentionList, PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { Badge, Kpi, Section, pct } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { MAX_SPAN_DAYS, delta } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import type { QuotationOverview } from '@/lib/overviews/quotations'
import QuotationsOverviewSkeleton from './QuotationsOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

// Series labels are catalog keys, translated at render.
// i18n-keys: admin.commerce.quotations.overview.series.*
const SERIES: SeriesDef[] = [
  { key: 'sentValue', label: 'quotedValue', color: 'rgb(59 130 246)', kind: 'area', axis: 'money' },
  { key: 'sent', label: 'sent', color: 'rgb(224 123 63)', kind: 'bar', axis: 'count' },
  { key: 'accepted', label: 'accepted', color: 'rgb(16 185 129)', kind: 'line', axis: 'count' },
]

const days = (v: number | null, t: ReturnType<typeof useTranslations>) =>
  v == null
    ? '-'
    : v < 1
      ? t('quotations.overview.hoursShort', { hours: String(Math.max(1, Math.round(v * 24))) })
      : t('quotations.overview.daysShort', { days: v.toFixed(1) })

export default function QuotationsOverview() {
  const t = useTranslations('admin.commerce')
  const [period, setPeriod] = usePeriod()
  const sp = useSearchParams()
  // KPIs and charts follow the list's filters; the PeriodBar owns from / to (the quote date).
  const filters = useFilterQuery(QUOTATION_FIELDS, { aliases: QUOTATION_ALIASES, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<QuotationOverview>(
    `/api/admin/quotations/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const clamped = !!sp.get('from') && sp.get('from') !== period.from

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={quotationsInsights(t)} />} />
      <ListFilters
        entity="quotations"
        fields={QUOTATION_FIELDS}
        aliases={QUOTATION_ALIASES}
        search={QUOTATION_SEARCH}
        period
        noun={t('quotations.noun')}
        tab="overview"
      />
      {clamped && (
        <p className="text-xs text-foreground-muted">
          {t('quotations.overview.clamped', { days: MAX_SPAN_DAYS, from: period.from, to: period.to })}
        </p>
      )}
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {!data ? loading && <QuotationsOverviewSkeleton /> : <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: QuotationOverview }) {
  const { money, count } = useStoreKpiFormats()
  const t = useTranslations('admin.commerce')
  // i18n-keys: admin.commerce.quotations.overview.series.*
  const series = SERIES.map(s => ({ ...s, label: t(`quotations.overview.series.${s.label}`) }))
  const c = d.kpis.current
  const p = d.kpis.previous
  const w = d.won.current
  const wp = d.won.previous
  return (
    <>
      <WidgetArea area="quotations.overview.kpis">
        <Kpi
          label={t('quotations.overview.kpi.sent')}
          value={count(c.sent)}
          delta={delta(c.sent, p.sent)}
          sub={t('quotations.overview.sub.createdCustomers', { created: count(c.created), count: c.customers, shown: count(c.customers) })}
        />
        <Kpi label={t('quotations.overview.kpi.quotedValue')} value={money(c.sentValue)} delta={delta(c.sentValue, p.sentValue)} highlight />
        <Kpi
          label={t('quotations.overview.kpi.accepted')}
          value={count(c.accepted)}
          delta={delta(c.accepted, p.accepted)}
          sub={t('quotations.overview.sub.ofThose', { amount: money(c.acceptedValue) })}
        />
        <Kpi
          label={t('quotations.overview.kpi.conversion')}
          value={pct(c.conversion)}
          delta={delta(c.conversion, p.conversion)}
          sub={t('quotations.overview.sub.byValue', { pct: pct(c.valueConversion) })}
        />
        <Kpi
          label={t('quotations.overview.kpi.won')}
          value={money(w.value)}
          delta={delta(w.value, wp.value)}
          sub={t('quotations.overview.sub.fromQuotes', { count: w.count, shown: count(w.count) })}
        />
        <Kpi
          label={t('quotations.overview.kpi.timeToAccept')}
          value={days(w.avgDaysToAccept, t)}
          delta={delta(w.avgDaysToAccept, wp.avgDaysToAccept)}
          invert
          sub={t('quotations.overview.sub.createdToInvoice')}
        />
        <Kpi
          label={t('quotations.overview.kpi.openPipeline')}
          value={money(d.pipeline.openValue)}
          sub={t('quotations.overview.sub.openWithin', { count: d.pipeline.open, shown: count(d.pipeline.open), days: d.validDays })}
        />
        <Kpi label={t('quotations.overview.kpi.expiringWeek')} value={count(d.pipeline.expiring)} sub={money(d.pipeline.expiringValue)} />
        <Kpi label={t('quotations.overview.kpi.averageQuote')} value={money(c.avgQuote)} delta={delta(c.avgQuote, p.avgQuote)} />
        <Kpi
          label={t('quotations.overview.kpi.lapsed')}
          value={count(d.pipeline.lapsed)}
          sub={t('quotations.overview.sub.past', { amount: money(d.pipeline.lapsedValue), days: d.validDays })}
        />
      </WidgetArea>
      <p className="text-[11px] text-foreground-muted -mt-2">
        {t('quotations.overview.note', { days: d.validDays })}
      </p>

      <WidgetArea area="quotations.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <AttentionList items={d.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
        <Section title={t('quotations.overview.expiringSoon')}>
          <Table
            rows={d.expiring}
            rowKey={r => r.id}
            empty={t('quotations.overview.noOpen')}
            cols={[
              {
                key: 'number',
                label: t('quotations.overview.cols.quote'),
                render: r => (
                  <Link href={ap(r.href)} className="text-accent-500 hover:underline">
                    {r.number}
                  </Link>
                ),
              },
              { key: 'customer', wrap: true, label: t('quotations.cols.customer'), render: r => r.customer },
              {
                key: 'left',
                label: t('quotations.overview.cols.left'),
                num: true,
                render: r => <Badge tone={r.daysLeft <= 7 ? 'amber' : 'muted'}>{t('quotations.overview.daysShort', { days: String(r.daysLeft) })}</Badge>,
              },
              { key: 'amount', label: t('quotations.overview.cols.value'), num: true, render: r => money(r.amount) },
            ]}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="quotations.overview.trend" kind="blocks" cols={1}>
      <Section title={t('quotations.overview.overTime')}>
        <TrendChart
          points={d.series}
          bucket={d.bucket}
          series={series}
          ariaLabel={t('quotations.overview.chartAria')}
        />
      </Section>
      </WidgetArea>

      <WidgetArea area="quotations.overview.top_customers" kind="blocks" cols={1}>
      <Section title={t('quotations.overview.topCustomers')}>
        <Table
          rows={d.topCustomers}
          rowKey={r => r.name}
          empty={t('quotations.overview.noneSent')}
          cols={[
            { key: 'name', wrap: true, label: t('quotations.cols.customer'), render: r => r.name },
            { key: 'quotes', label: t('quotations.overview.cols.quotes'), num: true, sort: r => r.quotes, render: r => count(r.quotes) },
            { key: 'quoted', label: t('quotations.overview.cols.quoted'), num: true, sort: r => r.quoted, render: r => money(r.quoted) },
            { key: 'accepted', label: t('quotations.overview.kpi.accepted'), num: true, sort: r => r.accepted, render: r => count(r.accepted) },
            {
              key: 'value',
              label: t('quotations.overview.cols.acceptedValue'),
              num: true,
              sort: r => r.acceptedValue,
              render: r => money(r.acceptedValue),
            },
            { key: 'rate', label: t('quotations.overview.kpi.conversion'), num: true, render: r => pct(r.quotes ? r.accepted / r.quotes : null) },
          ]}
        />
      </Section>
      </WidgetArea>
    </>
  )
}
