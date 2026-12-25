'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Empty, Kpi, Section, Table, change, count, pct, type Col } from '@/components/admin/channels/ui'
import { BarSeries, CHART_MUTED, chartColor } from '@/components/admin/traffic/charts'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { EcomAcquisition, EcomChannelRow, EcomDrillRow } from '@controller/lib/marketing/ecom-traffic/types'
import { Change, Note, rateText, ratio, serverLabel, useBucketLabel } from './shared'

type Drill = 'source' | 'campaign' | 'term' | 'content' | 'referrer'
const DRILLS: Drill[] = ['source', 'campaign', 'term', 'content', 'referrer']

export default function AcquisitionTab({ data }: { data: EcomAcquisition }) {
  const t = useTranslations('controller.marketing')
  const bucketText = useBucketLabel()
  const [drill, setDrill] = useState<Drill>('source')
  const prev = new Map(data.previousChannels.map(c => [c.channel, c]))
  const totals = data.totals
  if (!totals.sessions) return <Empty msg={t('traffic.acquisition.empty')} />

  const visits = t('traffic.cols.visits')
  const signups = t('traffic.cols.signups')
  const signupRate = t('traffic.cols.signupRate')
  // i18n-keys: controller.marketing.traffic.acquisition.drills.*
  const drillName = (id: Drill) => t(`traffic.acquisition.drills.${id}`)

  const paid = data.channels.filter(c => c.paid)
  const paidSessions = paid.reduce((s, c) => s + c.sessions, 0)
  const paidSignups = paid.reduce((s, c) => s + c.signups, 0)

  const channelCols: Col<EcomChannelRow>[] = [
    {
      key: 'label',
      label: t('traffic.cols.channel'),
      sort: r => serverLabel(t, r.label),
      render: r => (
        <span className="flex items-center gap-1.5">
          {serverLabel(t, r.label)}
          {r.paid && <Badge tone="amber">{t('traffic.acquisition.paidBadge')}</Badge>}
        </span>
      ),
    },
    {
      key: 'sessions',
      label: visits,
      num: true,
      sort: r => r.sessions,
      render: r => (
        <span className="flex flex-col items-end">
          {count(r.sessions)}
          <Change cur={r.sessions} prev={prev.get(r.channel)?.sessions ?? 0} />
        </span>
      ),
    },
    { key: 'new', label: t('traffic.cols.firstTime'), num: true, sort: r => r.newVisitors, render: r => count(r.newVisitors) },
    { key: 'conv', label: signupRate, num: true, sort: r => ratio(r.signups, r.sessions) ?? -1, render: r => rateText(r.signups, r.sessions, 1) },
    {
      key: 'signups',
      label: signups,
      num: true,
      sort: r => r.signups,
      render: r => (
        <span className="flex flex-col items-end">
          {count(r.signups)}
          <Change cur={r.signups} prev={prev.get(r.channel)?.signups ?? 0} />
        </span>
      ),
    },
    { key: 'subscribers', label: t('traffic.cols.subscribers'), num: true, sort: r => r.subscribers, render: r => count(r.subscribers) },
  ]

  const drillCols = (label: string): Col<EcomDrillRow>[] => [
    { key: 'key', label, wrap: true, render: r => <span className="break-all">{r.key}</span>, sort: r => r.key },
    { key: 'sessions', label: visits, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'conv', label: signupRate, num: true, sort: r => ratio(r.signups, r.sessions) ?? -1, render: r => rateText(r.signups, r.sessions, 1) },
    { key: 'signups', label: signups, num: true, sort: r => r.signups, render: r => count(r.signups) },
    { key: 'subscribers', label: t('traffic.cols.subscribers'), num: true, sort: r => r.subscribers, render: r => count(r.subscribers) },
  ]

  const rows = { source: data.sourceMedium, campaign: data.campaigns, term: data.terms, content: data.contents, referrer: data.referrers }[drill]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="console.marketing.traffic.acquisition.kpis">
        <Kpi key="visits" label={visits} value={count(totals.sessions)} />
        <Kpi key="signups" label={signups} value={count(totals.signups)} sub={t('traffic.acquisition.subscribersSub', { count: count(totals.subscribers) })} />
        <Kpi key="tagged" label={t('traffic.acquisition.tagged')} value={count(totals.taggedSessions)} sub={t('traffic.acquisition.taggedSub', { share: pct(ratio(totals.taggedSessions, totals.sessions), 0) })} />
        <Kpi key="paid_visits" label={t('traffic.acquisition.paidVisits')} value={count(paidSessions)} sub={t('traffic.acquisition.ofVisits', { share: pct(ratio(paidSessions, totals.sessions), 0) })} />
        <Kpi key="ad_signups" label={t('traffic.acquisition.adSignups')} value={count(paidSignups)} sub={t('traffic.acquisition.ofSignups', { share: pct(ratio(paidSignups, totals.signups), 0) })} />
        <Kpi key="channels" label={t('traffic.acquisition.channels')} value={count(data.channels.length)} delta={change(data.channels.length, data.previousChannels.length)} />
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.acquisition.charts" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
        <Section key="by_channel" title={t('traffic.byChannel')}>
          <Table rows={data.channels} cols={channelCols} rowKey={r => r.channel} empty={t('traffic.acquisition.noChannelData')} />
        </Section>

        <Section key="paid_trend" title={data.period.bucket === 'week' ? t('traffic.acquisition.paidByWeek') : t('traffic.acquisition.paidByDay')}>
          <BarSeries
            stacked
            rows={data.paidTrend}
            label={r => bucketText(r.bucket, data.period.bucket)}
            series={[
              { key: 'organic', label: t('traffic.acquisition.organicSeries'), color: CHART_MUTED },
              { key: 'paid', label: t('traffic.acquisition.paidSeries'), color: chartColor(4) },
            ]}
          />
        </Section>

        <Section key="drill_down" title={t('traffic.acquisition.drillDown')}>
          <div className="space-y-3">
            <SegmentedControl<Drill> value={drill} onChange={setDrill} options={DRILLS.map(id => ({ value: id, label: drillName(id) }))} ariaLabel={t('traffic.acquisition.drillDown')} />
            {/* i18n-keys: controller.marketing.traffic.acquisition.drillEmpty.* */}
            <Table key={drill} rows={rows} cols={drillCols(drillName(drill))} rowKey={r => r.key} empty={t(`traffic.acquisition.drillEmpty.${drill}`)} />
          </div>
        </Section>
      </WidgetArea>

      <Note>{t('traffic.acquisition.note')}</Note>
    </div>
  )
}
