'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { PageInsights } from '@/components/admin/insights'
import { useReturnsInsights } from './returns-insights'
import { Kpi, Section, Banner, Table, Badge, pct, when } from '@/components/admin/channels/ui'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta, type Bucket, type Period } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { REQUEST_SEARCH, RETURN_FIELDS } from '@/lib/filters/fields/returns'
import { BreakdownBars, fmtDays, withAp } from '../../orders/_components/overview-shared'
import ReturnsOverviewSkeleton from './ReturnsOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

export interface ReturnsKpis {
  requests: number
  units: number
  value: number
  rejected: number
  delivered: number
  rate: number | null
  completed: number
  refunded: number
  closeDays: number | null
}

export interface ReturnsData {
  period: Period
  previous: Period
  bucket: Bucket
  kpis: { current: ReturnsKpis; previous: ReturnsKpis }
  snapshot: {
    pendingApproval: number
    awaitingPickup: number
    inTransitBack: number
    pendingInspection: number
    inspectedNotClosed: number
    open: number
  }
  byReason: { reason: string; label: string; count: number; value: number }[]
  byCondition: { condition: string; label: string; count: number }[]
  topProducts: {
    productId: string | null
    name: string
    slug: string | null
    requests: number
    units: number
    value: number
  }[]
  series: { label: string; requests: number }[]
  oldestOpen: {
    id: string
    status: string
    reason: string
    createdAt: string
    orderId: string
    orderNumber: string
    customer: string
  }[]
  attention: AttentionItem[]
}

// Reasons arrive as codes in the breakdown and as lib labels in the oldest-open table.
const REASON_KEYS: Record<string, string> = {
  defective: 'defective',
  wrong_item: 'wrongItem',
  not_as_described: 'notAsDescribed',
  damaged: 'damaged',
  other: 'other',
  withdrawal: 'withdrawal',
  Defective: 'defective',
  'Wrong item': 'wrongItem',
  'Not as described': 'notAsDescribed',
  'Damaged in transit': 'damaged',
  Other: 'other',
  'Withdrawal, no reason given': 'withdrawal',
}
const OPEN_STATUS_KEYS: Record<string, string> = { pending_approval: 'pendingApproval', approved: 'approved', received: 'received' }
const CONDITION_COLORS: Record<string, string> = {
  good: 'rgb(16 185 129)',
  defective: 'rgb(234 179 8)',
  damaged: 'rgb(239 68 68)',
}

export const statusLabel = (s: string) => s.replace(/_/g, ' ')

export default function ReturnsOverview() {
  const t = useTranslations('admin.commerce')
  const insights = useReturnsInsights()
  const [period, setPeriod] = usePeriod()
  // KPIs and charts follow the list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(RETURN_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<ReturnsData>(
    `/api/admin/returns/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters entity="returns" fields={RETURN_FIELDS} search={REQUEST_SEARCH} period noun={t('returns.title')} tab="overview" exportable />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <ReturnsOverviewSkeleton /> : data ? <Body d={data} /> : null}
    </div>
  )
}

function Body({ d }: { d: ReturnsData }) {
  const { money, count } = useStoreKpiFormats()
  const t = useTranslations('admin.commerce')
  const series: SeriesDef[] = [
    { key: 'requests', label: t('returns.overview.requests'), color: 'rgb(239 68 68)', kind: 'bar', axis: 'count', on: true },
  ]
  // i18n-keys: admin.commerce.returns.reason.*
  const reasonText = (r: string, fallback: string) => (REASON_KEYS[r] ? t(`returns.reason.${REASON_KEYS[r]}`) : fallback)
  // i18n-keys: admin.commerce.returns.conditionChart.*
  const conditionText = (code: string, fallback: string) => (code in CONDITION_COLORS ? t(`returns.conditionChart.${code}`) : fallback)
  const canEditProducts = useCanWrite('products')
  const canViewProducts = useHasScope('products:read')
  const c = d.kpis.current
  const p = d.kpis.previous
  const s = d.snapshot
  const stages = [
    { label: t('returns.stage.waitingApproval'), value: s.pendingApproval },
    { label: t('returns.stage.noPickup'), value: s.awaitingPickup },
    { label: t('returns.stage.comingBack'), value: s.inTransitBack },
    { label: t('returns.stage.toInspect'), value: s.pendingInspection },
    { label: t('returns.stage.toRefund'), value: s.inspectedNotClosed },
  ]
  const conditionTotal = d.byCondition.reduce((a, r) => a + r.count, 0)

  return (
    <>
      <WidgetArea area="returns.overview.kpis">
        <Kpi label={t('returns.overview.requests')} value={count(c.requests)} delta={delta(c.requests, p.requests)} invert highlight />
        <Kpi
          label={t('returns.overview.rate')}
          value={pct(c.rate)}
          delta={delta(c.rate, p.rate)}
          invert
          sub={t('returns.overview.ofDelivered', { count: count(c.delivered) })}
        />
        <Kpi
          label={t('returns.overview.valueRequested')}
          value={money(c.value)}
          delta={delta(c.value, p.value)}
          invert
          sub={t('returns.overview.unitsSub', { count: c.units, shown: count(c.units) })}
        />
        <Kpi
          label={t('returns.overview.refunded')}
          value={money(c.refunded)}
          delta={delta(c.refunded, p.refunded)}
          invert
          sub={t('returns.overview.closedSub', { count: c.completed, shown: count(c.completed) })}
        />
        <Kpi label={t('returns.overview.timeToClose')} value={fmtDays(c.closeDays, t)} delta={delta(c.closeDays, p.closeDays)} invert />
        <Kpi label={t('returns.overview.openNow')} value={count(s.open)} sub={t('returns.overview.rejectedSub', { count: c.rejected, shown: count(c.rejected) })} />
      </WidgetArea>

      <WidgetArea area="returns.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AttentionList items={withAp(d.attention)} title={t('returns.overview.needsAttention')} empty={t('returns.overview.nothingNeedsAttention')} />
        <Section title={t('returns.overview.openByStage')}>
          <ul className="divide-y divide-border-default text-sm">
            {stages.map(st => (
              <li key={st.label} className="flex items-center justify-between py-2">
                <span className="text-foreground">{st.label}</span>
                <span className={`tabular-nums ${st.value ? 'text-foreground font-medium' : 'text-foreground-muted'}`}>
                  {count(st.value)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </WidgetArea>

      <WidgetArea area="returns.overview.trend" kind="blocks" cols={1}>
      <Section title={t('returns.overview.overTime')}>
        <TrendChart
          points={d.series}
          series={series}
          bucket={d.bucket}
          height={200}
          ariaLabel={t('returns.overview.chartAria')}
        />
      </Section>
      </WidgetArea>

      <WidgetArea area="returns.overview.charts" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={t('returns.overview.byReason')}>
          <BreakdownBars rows={d.byReason.map(r => ({ label: reasonText(r.reason, r.label), value: r.count, sub: money(r.value) }))} />
        </Section>
        <Section title={t('returns.overview.inspectedCondition')}>
          {conditionTotal ? (
            <DonutSplit
              segments={d.byCondition.map(r => ({
                label: conditionText(r.condition, r.label),
                value: r.count,
                color: CONDITION_COLORS[r.condition] ?? 'rgb(148 163 184)',
              }))}
              centerLabel={t('returns.overview.inspected')}
              centerValue={count(conditionTotal)}
            />
          ) : (
            <p className="text-sm text-foreground-muted py-4 text-center">{t('returns.overview.nothingInspected')}</p>
          )}
        </Section>
      </WidgetArea>

      <WidgetArea area="returns.overview.lists" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={t('returns.overview.mostReturned')}>
          <Table
            rows={d.topProducts}
            rowKey={r => r.productId ?? r.name}
            empty={t('returns.overview.noReturnedProducts')}
            cols={[
              {
                key: 'name',
                label: t('returns.cols.product'),
                wrap: true,
                render: r =>
                  r.productId && canViewProducts ? (
                    <Link href={ap(`/admin/products/${r.productId}${canEditProducts ? '/edit' : ''}`)} className="hover:text-accent-500">
                      {r.name}
                    </Link>
                  ) : (
                    r.name
                  ),
              },
              { key: 'requests', label: t('returns.cols.requests'), num: true, render: r => count(r.requests), sort: r => r.requests },
              { key: 'units', label: t('returns.cols.units'), num: true, hideUnder: 'md', render: r => count(r.units), sort: r => r.units },
              { key: 'value', label: t('returns.cols.value'), num: true, render: r => money(r.value), sort: r => r.value },
            ]}
          />
        </Section>
        <OldestOpen rows={d.oldestOpen} />
      </WidgetArea>
    </>
  )
}

export function OldestOpen({
  rows,
  title,
}: {
  rows: ReturnsData['oldestOpen']
  title?: string
}) {
  const tz = useStoreConfig().region?.timeZone
  const t = useTranslations('admin.commerce')
  // i18n-keys: admin.commerce.returns.openStatus.*
  const statusText = (s: string) => (OPEN_STATUS_KEYS[s] ? t(`returns.openStatus.${OPEN_STATUS_KEYS[s]}`) : statusLabel(s))
  // i18n-keys: admin.commerce.returns.reason.*
  const reasonText = (r: string) => (REASON_KEYS[r] ? t(`returns.reason.${REASON_KEYS[r]}`) : r)
  return (
    <Section title={title ?? t('returns.overview.oldestOpen')}>
      <Table
        rows={rows}
        rowKey={r => r.id}
        empty={t('returns.overview.noOpen')}
        cols={[
          {
            key: 'order',
            label: t('returns.cols.order'),
            render: r => (
              <Link href={ap(`/admin/orders/${r.orderId}/view`)} className="hover:text-accent-500">
                {r.orderNumber}
              </Link>
            ),
          },
          { key: 'customer', wrap: true, label: t('returns.cols.customer'), hideUnder: 'lg', render: r => r.customer || '-' },
          { key: 'reason', label: t('returns.cols.reason'), hideUnder: 'md', wrap: true, render: r => reasonText(r.reason) },
          { key: 'status', label: t('returns.cols.status'), render: r => <Badge tone="amber">{statusText(r.status)}</Badge> },
          { key: 'created', label: t('returns.cols.raised'), hideUnder: 'sm', render: r => when(r.createdAt, tz) },
        ]}
      />
    </Section>
  )
}
