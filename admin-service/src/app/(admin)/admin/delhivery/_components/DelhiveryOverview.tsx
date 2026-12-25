'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { delhiveryInsights, pickupStatusWord } from './delhivery-insights'
import {
  Kpi,
  Section,
  Banner,
  Table,
  Badge,
  count,
  money,
  pct,
  when,
  type Tone,
} from '@/components/admin/channels/ui'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta, type Bucket, type Period } from '@/lib/overview/period'
import { fmtDays, withAp } from '../../orders/_components/overview-shared'
import DelhiveryOverviewSkeleton from './DelhiveryOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Kpis {
  shipments: number
  shippedValue: number
  delivered: number
  transitDays: number | null
  onTimeRate: number | null
  rto: number
  rtoRate: number | null
  freight: number
  billed: number
  freightPerOrder: number | null
  extraCharges: number
  weightDisputes: number
  codCollected: number
  codCollectedOrders: number
  codRemitted: number
  codRemittedOrders: number
  pickupRequests: number
  pickupAwbs: number
  pickupsPickedUp: number
  pickupsFailed: number
}

interface Data {
  period: Period
  previous: Period
  bucket: Bucket
  kpis: { current: Kpis; previous: Kpis }
  snapshot: {
    inTransit: number
    ndr: number
    overdue: number
    rtoOpen: number
    awaitingPickupRequest: number
    pendingPickups: number
    missedPickups: number
    codUnremitted: number
    codUnremittedValue: number
  }
  series: { label: string; shipped: number; delivered: number }[]
  zones: {
    zone: string
    label: string
    delivered: number
    avgDays: number | null
    promisedDays: number
    withinPromise: number | null
  }[]
  pickups: {
    id: string
    pickupId: string | null
    pickupDate: string
    awbCount: number
    status: string
    createdAt: string
  }[]
  attention: AttentionItem[]
}

const PICKUP_TONE: Record<string, Tone> = { pending: 'amber', failed: 'red', rescheduled: 'blue', picked_up: 'green' }

export default function DelhiveryOverview() {
  const t = useTranslations('admin.commerce')
  const insights = useMemo(() => delhiveryInsights(t), [t])
  const [period, setPeriod] = usePeriod()
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/delhivery/overview?from=${period.from}&to=${period.to}`
  )
  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <DelhiveryOverviewSkeleton /> : data ? <Body d={data} /> : null}
    </div>
  )
}

function Body({ d }: { d: Data }) {
  const t = useTranslations('admin.commerce')
  const series: SeriesDef[] = [
    { key: 'shipped', label: t('delhivery.overview.shipped'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
    { key: 'delivered', label: t('delhivery.kpi.delivered'), color: 'rgb(16 185 129)', kind: 'line', axis: 'count', on: true },
  ]
  const c = d.kpis.current
  const p = d.kpis.previous
  const s = d.snapshot
  return (
    <>
      <WidgetArea area="delhivery.overview.kpis">
        <Kpi label={t('delhivery.kpi.shipments')} value={count(c.shipments)} delta={delta(c.shipments, p.shipments)} highlight />
        <Kpi label={t('delhivery.kpi.delivered')} value={count(c.delivered)} delta={delta(c.delivered, p.delivered)} />
        <Kpi
          label={t('delhivery.kpi.inTransit')}
          value={count(s.inTransit)}
          sub={s.overdue ? t('delhivery.sub.pastPromised', { count: count(s.overdue) }) : undefined}
        />
        <Kpi label={t('delhivery.kpi.ndr')} value={count(s.ndr)} sub={t('delhivery.sub.openNow')} />
        <Kpi
          label={t('delhivery.kpi.rtoRate')}
          value={pct(c.rtoRate)}
          delta={delta(c.rtoRate, p.rtoRate)}
          invert
          sub={t('delhivery.sub.rto', { rto: count(c.rto), open: count(s.rtoOpen) })}
        />
        <Kpi
          label={t('delhivery.kpi.transitTime')}
          value={fmtDays(c.transitDays)}
          delta={delta(c.transitDays, p.transitDays)}
          invert
        />
        <Kpi
          label={t('delhivery.kpi.onTime')}
          value={pct(c.onTimeRate)}
          delta={delta(c.onTimeRate, p.onTimeRate)}
          sub={t('delhivery.sub.byPromised')}
        />
        <Kpi
          label={t('delhivery.kpi.freightPerOrder')}
          value={money(c.freightPerOrder)}
          delta={delta(c.freightPerOrder, p.freightPerOrder)}
          invert
          sub={t('delhivery.sub.billed', { count: count(c.billed) })}
        />
        <Kpi
          label={t('delhivery.kpi.freightBilled')}
          value={money(c.freight)}
          delta={delta(c.freight, p.freight)}
          invert
          sub={c.extraCharges ? t('delhivery.sub.extraWeight', { amount: money(c.extraCharges) }) : undefined}
        />
        <Kpi
          label={t('delhivery.kpi.codCollected')}
          value={money(c.codCollected)}
          delta={delta(c.codCollected, p.codCollected)}
          sub={t('delhivery.sub.orders', { count: count(c.codCollectedOrders) })}
        />
        <Kpi
          label={t('delhivery.kpi.codRemitted')}
          value={money(c.codRemitted)}
          delta={delta(c.codRemitted, p.codRemitted)}
          sub={t('delhivery.sub.outstanding', { amount: money(s.codUnremittedValue) })}
        />
        <Kpi
          label={t('delhivery.kpi.pickupRequests')}
          value={count(c.pickupRequests)}
          delta={delta(c.pickupRequests, p.pickupRequests)}
          sub={t('delhivery.sub.awbsFailed', { awbs: count(c.pickupAwbs), failed: count(c.pickupsFailed) })}
        />
      </WidgetArea>

      <WidgetArea area="delhivery.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AttentionList items={withAp(d.attention)} />
        <Section title={t('delhivery.section.pickupsNotCollected')}>
          <p className="text-xs text-foreground-muted mb-3">
            {s.missedPickups
              ? t('delhivery.overview.awaitingMissed', { awaiting: count(s.awaitingPickupRequest), pending: count(s.pendingPickups), missed: count(s.missedPickups) })
              : t('delhivery.overview.awaiting', { awaiting: count(s.awaitingPickupRequest), pending: count(s.pendingPickups) })}
          </p>
          <Table
            rows={d.pickups}
            rowKey={r => r.id}
            empty={t('delhivery.overview.noPickups')}
            cols={[
              { key: 'date', label: t('delhivery.col.pickupDateShort'), render: r => r.pickupDate },
              { key: 'id', label: t('delhivery.col.request'), hideUnder: 'sm', render: r => r.pickupId ?? '-' },
              { key: 'awbs', label: 'AWBs', num: true, render: r => count(r.awbCount) },
              {
                key: 'status',
                label: t('delhivery.col.status'),
                render: r => <Badge tone={PICKUP_TONE[r.status] ?? 'muted'}>{pickupStatusWord(t, r.status)}</Badge>,
              },
              { key: 'created', label: t('delhivery.col.raised'), hideUnder: 'md', render: r => when(r.createdAt) },
            ]}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="delhivery.overview.trend" kind="blocks" cols={1}>
      <Section title={t('delhivery.section.shippedDelivered')}>
        <TrendChart
          points={d.series}
          series={series}
          bucket={d.bucket}
          height={220}
          ariaLabel={t('delhivery.overview.chartAria')}
        />
      </Section>
      </WidgetArea>

      <WidgetArea area="delhivery.overview.zones" kind="blocks" cols={1}>
      <Section title={t('delhivery.section.zoneTime')}>
        <Table
          rows={d.zones}
          rowKey={r => r.zone}
          empty={t('delhivery.overview.noDeliveries')}
          cols={[
            { key: 'zone', label: t('delhivery.col.zone'), render: r => r.label },
            {
              key: 'delivered',
              label: t('delhivery.kpi.delivered'),
              num: true,
              render: r => count(r.delivered),
              sort: r => r.delivered,
            },
            { key: 'avg', label: t('delhivery.col.avgDays'), num: true, render: r => fmtDays(r.avgDays), sort: r => r.avgDays ?? -1 },
            { key: 'promised', label: t('delhivery.col.promised'), num: true, render: r => t('delhivery.overview.days', { count: r.promisedDays }) },
            {
              key: 'within',
              label: t('delhivery.col.withinPromise'),
              num: true,
              render: r => (
                <span className={r.withinPromise != null && r.withinPromise < 0.9 ? 'text-red-500' : ''}>
                  {pct(r.withinPromise)}
                </span>
              ),
              sort: r => r.withinPromise ?? -1,
            },
          ]}
        />
        <p className="mt-2 text-xs text-foreground-muted">
          {t('delhivery.overview.zonesNote')}
        </p>
      </Section>
      </WidgetArea>
    </>
  )
}
