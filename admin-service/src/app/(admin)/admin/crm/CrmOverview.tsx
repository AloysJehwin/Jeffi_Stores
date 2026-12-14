'use client'

import { useCallback, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import {
  Kpi,
  Section,
  Badge,
  Banner,
  Empty,
  api,
  money,
  count,
  pct,
  change,
  when,
  type Col,
} from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { PageHeader } from '@/components/admin/kit'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { TrendChart, type SeriesDef, type ChartPoint } from '@/components/admin/dashboard/Charts'
import { GroupLabel } from '@/components/admin/dashboard/Primitives'
import { ap } from '@/lib/shared/admin-path'
import DatePicker from '@/components/ui/DatePicker'
import type { CrmInsights as CrmInsightsData } from '@/lib/shared/crm-insights-shared'
import CrmInsights from './CrmInsights'
import { PERIOD_PRESETS, insightsRangeFor, matchPreset, periodText, presetPeriod, type Period } from './_lib/period'
import type { CohortRow, CrmOverviewData, OverviewAttention, TopCustomer } from './_lib/overview'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const DOT: Record<OverviewAttention['severity'], string> = {
  high: 'bg-red-500',
  medium: 'bg-amber-500',
  low: 'bg-border-default',
}

const TREND_SERIES: Omit<SeriesDef, 'label'>[] = [
  {
    key: 'returningRevenue',
    color: 'rgb(16 185 129)',
    kind: 'area',
    axis: 'money',
    on: true,
  },
  { key: 'newRevenue', color: 'rgb(59 130 246)', kind: 'area', axis: 'money', on: true },
  { key: 'newBuyers', color: 'rgb(224 123 63)', kind: 'bar', axis: 'count' },
  { key: 'returningBuyers', color: 'rgb(168 85 247)', kind: 'line', axis: 'count' },
]

function PeriodPicker({
  value,
  today,
  disabled,
  onChange,
}: {
  value: Period
  today: string
  disabled: boolean
  onChange: (p: Period) => void
}) {
  const t = useTranslations('admin.customers')
  const active = matchPreset(value, today)
  return (
    <div className="flex max-w-[calc(100vw-2rem)] flex-col gap-2 sm:max-w-none sm:flex-row sm:items-center sm:flex-wrap">
      <div className="flex h-control w-fit max-w-full overflow-x-auto gap-1 rounded-lg border border-border-default bg-surface-elevated p-0.5">
        {PERIOD_PRESETS.map(p => (
          <button
            key={p.key}
            type="button"
            disabled={disabled}
            onClick={() => onChange(presetPeriod(p.key, today))}
            className={`h-full shrink-0 px-2.5 text-xs font-medium rounded-md disabled:opacity-50 ${
              active === p.key ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'
            }`}
          >
            {/* i18n-keys: admin.customers.crm.period.* */}
            {t(`crm.period.${p.key}`)}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-xs text-foreground-muted">
        <span aria-label={t('crm.period.from')}>
          <DatePicker
            aria-label={t('crm.period.from')}
            value={value.from}
            max={value.to}
            disabled={disabled}
            onChange={v => v && onChange({ from: v, to: value.to })}
          />
        </span>
        <span>{t('crm.period.toWord')}</span>
        <span aria-label={t('crm.period.to')}>
          <DatePicker
            aria-label={t('crm.period.to')}
            value={value.to}
            min={value.from}
            max={today}
            disabled={disabled}
            onChange={v => v && onChange({ from: value.from, to: v })}
          />
        </span>
      </div>
    </div>
  )
}

function AttentionList({ items, host }: { items: OverviewAttention[]; host: string }) {
  const t = useTranslations('admin.customers')
  if (!items.length) return <p className="text-sm text-foreground-muted">{t('crm.overview.noAttention')}</p>
  return (
    <div className="divide-y divide-border-default">
      {items.map(it => (
        <Link
          key={it.key}
          href={ap(it.href, host)}
          className="flex items-center gap-3 py-2.5 group hover:bg-surface-secondary/50 -mx-2 px-2 rounded-lg transition-colors"
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${DOT[it.severity]}`} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground group-hover:text-accent-600 transition-colors">
              {it.label}
            </p>
            <p className="text-[11px] text-foreground-muted mt-0.5">{it.sub}</p>
          </div>
        </Link>
      ))}
    </div>
  )
}

function cohortLabel(ym: string, locale: string) {
  return formatDate(`${ym}-01T00:00:00Z`, locale, { month: 'short', year: '2-digit' }, 'UTC')
}

function cellStyle(v: number | null) {
  if (v == null) return undefined
  const alpha = Math.max(0.06, Math.min(0.9, v))
  return { background: `rgb(16 185 129 / ${alpha})`, color: alpha > 0.55 ? '#fff' : undefined }
}

function CohortTable({ rows }: { rows: CohortRow[] }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  if (!rows.length) return <Empty msg={t('crm.overview.noCohorts')} />
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-xs border-separate border-spacing-1">
        <thead>
          <tr>
            <th className="text-left font-medium text-foreground-muted px-1 py-1">{t('crm.overview.firstOrder')}</th>
            <th className="text-right font-medium text-foreground-muted px-1 py-1">{t('crm.common.customers')}</th>
            {[1, 2, 3, 4, 5, 6].map(m => (
              <th key={m} className="text-right font-medium text-foreground-muted px-1.5 py-1 tabular-nums">
                M{m}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.cohort}>
              <td className="text-foreground-secondary px-1 py-1 whitespace-nowrap">{cohortLabel(r.cohort, locale)}</td>
              <td className="text-right text-foreground px-1 py-1 tabular-nums">{count(r.size)}</td>
              {r.retention.map((v, i) => (
                <td key={i} className="text-right px-1.5 py-1 tabular-nums rounded text-foreground" style={cellStyle(v)}>
                  {v == null ? '' : `${Math.round(v * 100)}%`}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function riskBadge(c: TopCustomer, t: T) {
  if (c.healthScore == null) return <Badge>{t('crm.overview.notScored')}</Badge>
  const tone = c.churnRisk === 'high' ? 'red' : c.churnRisk === 'rising_concern' ? 'amber' : 'green'
  return <Badge tone={tone}>{c.healthScore}</Badge>
}

export default function CrmOverview({
  initial,
  today,
  host,
  insights,
  attentionQueue,
  tasks,
  health,
  segments,
  activity,
}: {
  initial: CrmOverviewData
  today: string
  host: string
  insights: CrmInsightsData | null
  attentionQueue: ReactNode
  tasks: ReactNode
  health: ReactNode
  segments: ReactNode
  activity: ReactNode
}) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const [data, setData] = useState<CrmOverviewData>(initial)
  const [period, setPeriod] = useState<Period>(initial.period)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const changePeriod = useCallback(
    async (p: Period) => {
      if (p.from > p.to || (p.from === period.from && p.to === period.to)) return
      setPeriod(p)
      setLoading(true)
      setError(null)
      // History only: a router navigation would re-run the whole server page.
      const url = new URL(window.location.href)
      url.searchParams.set('from', p.from)
      url.searchParams.set('to', p.to)
      window.history.replaceState(null, '', url)
      const { ok, data: d } = await api<CrmOverviewData>(`/api/admin/crm/overview?from=${p.from}&to=${p.to}`).catch(
        () => ({
          ok: false,
          data: { error: t('crm.overview.networkError') } as CrmOverviewData & { error?: string },
        })
      )
      if (ok) setData(d)
      else setError(d.error || t('crm.overview.failedToLoad'))
      setLoading(false)
    },
    [period, t]
  )

  const k = data.current
  const p = data.prior
  const syncRange = insightsRangeFor(matchPreset(period, today))
  const points: ChartPoint[] = data.trend.map(row => ({ ...row }))
  // i18n-keys: admin.customers.crm.overview.series.*
  const series: SeriesDef[] = TREND_SERIES.map(s => ({ ...s, label: t(`crm.overview.series.${s.key}`) }))

  const cols: Col<TopCustomer>[] = [
    {
      key: 'name',
      wrap: true,
      label: t('crm.overview.col.customer'),
      render: c => (
        <Link href={ap(`/admin/customers/${c.id}`, host)} className="block min-w-0 hover:text-accent-500">
          <span className="font-medium text-foreground">{c.name}</span>
          {c.email && <span className="block text-[11px] text-foreground-muted truncate max-w-[14rem]" title={c.email}>{c.email}</span>}
        </Link>
      ),
    },
    { key: 'orders', label: t('crm.overview.col.orders'), num: true, render: c => count(c.orders), sort: c => c.orders },
    { key: 'revenue', label: t('crm.overview.col.revenue'), num: true, render: c => money(c.revenue), sort: c => c.revenue },
    { key: 'ltv', label: t('crm.overview.col.lifetime'), num: true, render: c => money(c.ltv), sort: c => c.ltv },
    {
      key: 'last',
      label: t('crm.overview.col.lastOrder'),
      render: c => <span className="whitespace-nowrap text-xs">{when(c.lastAt)}</span>,
    },
    { key: 'health', label: t('crm.overview.col.health'), render: c => riskBadge(c, t), sort: c => c.healthScore ?? -1 },
  ]

  const picker = <PeriodPicker value={period} today={today} disabled={loading} onChange={changePeriod} />

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('crm.title')}
        description={t('crm.period.comparedWith', { period: periodText(data.period, locale, t), previous: periodText(data.previous, locale, t) })}
        actions={
          <>
            <ExportButton exportKey="crm.watchlist" />
            <div className="contents max-md:hidden">{picker}</div>
          </>
        }
      />
      {/* Phones: the picker is too wide for the header's corner, so it gets its own row. */}
      <div className="md:hidden">{picker}</div>

      {error && <Banner ok={false}>{error}</Banner>}

      <div className={`grid gap-3 grid-cols-2 md:grid-cols-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <Kpi
          label={t('crm.overview.kpi.totalCustomers')}
          value={count(k.totalCustomers)}
          delta={change(k.totalCustomers, p.totalCustomers)}
          sub={t('crm.overview.kpi.totalSub')}
        />
        <Kpi
          label={t('crm.overview.kpi.newCustomers')}
          value={count(k.newCustomers)}
          delta={change(k.newCustomers, p.newCustomers)}
          sub={t('crm.overview.kpi.newSub', { n: count(k.firstTimeBuyers) })}
        />
        <Kpi
          label={t('crm.overview.kpi.activeCustomers')}
          value={count(k.activeCustomers)}
          delta={change(k.activeCustomers, p.activeCustomers)}
          sub={t('crm.overview.kpi.activeSub', { n: count(k.orders) })}
          highlight
        />
        <Kpi
          label={t('crm.overview.kpi.repeatRate')}
          value={pct(k.repeatRate, 0)}
          delta={k.repeatRate != null && p.repeatRate != null ? change(k.repeatRate, p.repeatRate) : null}
          sub={t('crm.overview.kpi.repeatSub')}
        />
        <Kpi
          label={t('crm.overview.kpi.aov')}
          value={money(k.aov)}
          delta={k.aov != null && p.aov != null ? change(k.aov, p.aov) : null}
        />
        <Kpi
          label={t('crm.overview.kpi.revenuePerCustomer')}
          value={money(k.revenuePerCustomer)}
          delta={
            k.revenuePerCustomer != null && p.revenuePerCustomer != null
              ? change(k.revenuePerCustomer, p.revenuePerCustomer)
              : null
          }
          sub={t('crm.overview.kpi.revenueSub', { amount: money(k.revenue) })}
        />
        <Kpi
          label={t('crm.overview.kpi.clv')}
          value={money(k.avgClv)}
          delta={k.avgClv != null && p.avgClv != null ? change(k.avgClv, p.avgClv) : null}
          sub={t('crm.overview.kpi.clvSub', { n: count(k.buyersToDate) })}
        />
        <Kpi
          label={t('crm.overview.kpi.atRisk')}
          value={count(k.atRisk + k.churned)}
          delta={change(k.atRisk + k.churned, p.atRisk + p.churned)}
          invert
          sub={t('crm.overview.kpi.atRiskSub', { atRisk: count(k.atRisk), churned: count(k.churned) })}
        />
      </div>
      <p className="text-[11px] text-foreground-muted -mt-2">
        {t('crm.overview.revenueNote')}
      </p>

      <GroupLabel title={t('crm.overview.needsAttention')} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Section title={t('crm.overview.customerTrends')}>
          <AttentionList items={data.attention} host={host} />
        </Section>
        <div className="space-y-5">
          {attentionQueue}
          {tasks}
        </div>
      </div>

      <GroupLabel title={t('crm.overview.customersAndRevenue')} hint={periodText(data.period, locale, t)} />
      <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <Section title={t('crm.overview.newVsReturning')}>
          <TrendChart
            points={points}
            bucket={data.bucket}
            series={series}
            ariaLabel={t('crm.overview.chartLabel')}
          />
        </Section>
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
          <div className="xl:col-span-3 min-w-0 xl:flex xl:flex-col xl:[&>*]:flex-1">
            <Section title={t('crm.overview.topCustomers')} action={<ExportButton exportKey="crm.top-customers" range={period} />}>
              <Table
                rows={data.topCustomers}
                cols={cols}
                rowKey={c => c.id}
                empty={t('crm.overview.noCustomerOrders')}
                pageSize={10}
              />
            </Section>
          </div>
          <div className="xl:col-span-2 min-w-0 xl:flex xl:flex-col xl:[&>*]:flex-1">
            <Section title={t('crm.overview.retention')} action={<ExportButton exportKey="crm.cohorts" />}>
              <p className="text-[11px] text-foreground-muted -mt-2 mb-3">
                {t('crm.overview.retentionHelp')}
              </p>
              <CohortTable rows={data.cohorts} />
            </Section>
          </div>
        </div>
      </div>

      <GroupLabel title={t('crm.overview.health')} hint={t('crm.overview.current')} />
      {health}

      <GroupLabel title={t('crm.overview.segments')} />
      {segments}

      <GroupLabel title={t('crm.overview.activity')} />
      {activity}

      {insights && (
        <>
          <GroupLabel
            title={t('crm.overview.deepDive')}
            hint={t(syncRange ? 'crm.overview.hintSynced' : 'crm.overview.hintOwn')}
          />
          <CrmInsights initial={insights} syncRange={syncRange} />
        </>
      )}
    </div>
  )
}
