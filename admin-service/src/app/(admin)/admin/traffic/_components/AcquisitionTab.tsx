'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Empty, Kpi, Section, Tabs, change, pct, type Col } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { AcquisitionData, ChannelRow, DrillRow } from '@/lib/traffic/types'
import { BarSeries } from '@/components/admin/traffic/charts'
import { Change, Note, rateText, ratio, useBucketLabel, useChannelLabel } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type Drill = 'source' | 'campaign' | 'referrer'

export default function AcquisitionTab({ data }: { data: AcquisitionData }) {
  const t = useTranslations('admin.marketing')
  const { count, money } = useStoreKpiFormats()
  const bucketLabel = useBucketLabel()
  const channelLabel = useChannelLabel()
  const [drill, setDrill] = useState<Drill>('source')
  const prev = new Map(data.previousChannels.map(c => [c.channel, c]))
  const totals = data.totals
  if (!totals.sessions && !totals.orders) return <Empty msg={t('traffic.emptySessionsOrders')} />

  const paid = data.channels.filter(c => c.paid)
  const paidSessions = paid.reduce((s, c) => s + c.sessions, 0)
  const paidRevenue = paid.reduce((s, c) => s + c.revenue, 0)

  const channelCols: Col<ChannelRow>[] = [
    {
      key: 'label',
      label: t('traffic.columns.channel'),
      render: r => (
        <span className="flex items-center gap-1.5">
          {channelLabel(r.label, r.channel)}
          {r.paid && <Badge tone="amber">{t('traffic.acquisition.paidBadge')}</Badge>}
        </span>
      ),
      sort: r => channelLabel(r.label, r.channel),
    },
    {
      key: 'sessions',
      label: t('traffic.columns.sessions'),
      num: true,
      sort: r => r.sessions,
      render: r => (
        <span className="flex flex-col items-end">
          {count(r.sessions)}
          <Change cur={r.sessions} prev={prev.get(r.channel)?.sessions ?? 0} />
        </span>
      ),
    },
    { key: 'new', label: t('traffic.columns.newVisitors'), num: true, sort: r => r.newVisitors, render: r => count(r.newVisitors) },
    { key: 'conv', label: t('traffic.columns.conversion'), num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 2) },
    {
      key: 'orders',
      label: t('traffic.columns.orders'),
      num: true,
      sort: r => r.orders,
      render: r => (
        <span className="flex flex-col items-end">
          {count(r.orders)}
          <Change cur={r.orders} prev={prev.get(r.channel)?.orders ?? 0} />
        </span>
      ),
    },
    { key: 'revenue', label: t('traffic.columns.revenue'), num: true, sort: r => r.revenue, render: r => money(r.revenue) },
    { key: 'rps', label: t('traffic.columns.revenuePerSession'), num: true, sort: r => ratio(r.revenue, r.sessions) ?? -1, render: r => money(ratio(r.revenue, r.sessions), 2) },
  ]

  const drillCols = (keyLabel: string, tracked: boolean): Col<DrillRow>[] => [
    { key: 'key', label: keyLabel, render: r => <span className="break-all">{r.key}</span>, sort: r => r.key },
    { key: 'sessions', label: t('traffic.columns.sessions'), num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'conv', label: t('traffic.columns.conversion'), num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 2) },
    { key: 'orders', label: t(tracked ? 'traffic.columns.ordersTracked' : 'traffic.columns.orders'), num: true, sort: r => r.orders, render: r => count(r.orders) },
    { key: 'revenue', label: t('traffic.columns.revenue'), num: true, sort: r => r.revenue, render: r => money(r.revenue) },
  ]

  const rows = drill === 'source' ? data.sourceMedium : drill === 'campaign' ? data.campaigns : data.referrers

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.acquisition.kpis">
        <Kpi label={t('traffic.columns.sessions')} value={count(totals.sessions)} />
        <Kpi label={t('traffic.kpi.onlineOrders')} value={count(totals.orders)} sub={money(totals.revenue)} />
        <Kpi label={t('traffic.kpi.attributedOrders')} value={count(totals.attributedOrders)} sub={t('traffic.acquisition.attributedSub', { share: pct(ratio(totals.attributedOrders, totals.orders), 0) })} />
        <Kpi label={t('traffic.kpi.paidSessions')} value={count(paidSessions)} sub={t('traffic.acquisition.paidSessionsSub', { share: pct(ratio(paidSessions, totals.sessions), 0) })} />
        <Kpi label={t('traffic.kpi.paidRevenue')} value={money(paidRevenue)} sub={t('traffic.acquisition.paidRevenueSub', { share: pct(ratio(paidRevenue, totals.revenue), 0) })} />
        <Kpi
          label={t('traffic.kpi.channels')}
          value={count(data.channels.length)}
          delta={change(data.channels.length, data.previousChannels.length)}
        />
      </WidgetArea>

      <WidgetArea area="traffic.acquisition.channels" kind="blocks" cols={1}>
      <Section title={t('traffic.sections.byChannel')}>
        <Table rows={data.channels} cols={channelCols} rowKey={r => r.channel} empty={t('traffic.acquisition.noChannelData')} />
      </Section>
      </WidgetArea>

      <WidgetArea area="traffic.acquisition.trend" kind="blocks" cols={1}>
      <Section title={t(data.period.bucket === 'week' ? 'traffic.sections.paidOrganicByWeek' : 'traffic.sections.paidOrganicByDay')}>
        <BarSeries
          stacked
          rows={data.paidTrend}
          label={r => bucketLabel(r.bucket, data.period.bucket)}
          series={[
            { key: 'organic', label: t('traffic.acquisition.organicDirect'), color: 'rgba(148,163,184,0.7)' },
            { key: 'paid', label: t('traffic.acquisition.paid'), color: '#f97316' },
          ]}
        />
      </Section>
      </WidgetArea>

      <Section title={t('traffic.sections.drillDown')}>
        <div className="space-y-3">
          <Tabs<Drill>
            value={drill}
            onChange={setDrill}
            tabs={[
              { id: 'source', label: t('traffic.columns.sourceMedium') },
              { id: 'campaign', label: t('traffic.acquisition.utmCampaign') },
              { id: 'referrer', label: t('traffic.acquisition.referrerDomain') },
            ]}
          />
          <Table
            key={drill}
            rows={rows}
            cols={drillCols(t(drill === 'source' ? 'traffic.columns.sourceMedium' : drill === 'campaign' ? 'traffic.columns.campaign' : 'traffic.columns.referrer'), drill === 'referrer')}
            rowKey={r => r.key}
            empty={t(drill === 'campaign' ? 'traffic.acquisition.noCampaigns' : drill === 'referrer' ? 'traffic.acquisition.noReferrers' : 'traffic.acquisition.noData')}
          />
        </div>
      </Section>

      <Note>
        {t('traffic.acquisition.note', { campaignTag: 'utm_campaign=social_<id>' })}
      </Note>
    </div>
  )
}
