'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Empty, Kpi, Section, Table, change, count, pct, type Col } from '@/components/admin/channels/ui'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { CHART_MUTED, chartColor } from '@/components/admin/traffic/charts'
import { Segmented } from '../../../../../_ui/choice'
import { GrowBars } from './charts'
import type { ShowcaseAcquisition, ShowcaseChannelRow, ShowcaseDrillRow } from '@/lib/traffic/showcase-types'
import { Change, Note, bucketLabel, rateText, ratio, serverLabel } from './shared'

type Drill = 'source' | 'campaign' | 'term' | 'content' | 'referrer'

const DRILLS: Drill[] = ['source', 'campaign', 'term', 'content', 'referrer']

export default function AcquisitionTab({ data }: { data: ShowcaseAcquisition }) {
  const t = useTranslations('controller.ecom')
  const [drill, setDrill] = useState<Drill>('source')
  const prev = new Map(data.previousChannels.map(c => [c.channel, c]))
  const totals = data.totals
  if (!totals.sessions && !totals.leads) return <Empty msg={t('showcase.analytics.acquisition.empty')} />

  const visits = t('showcase.analytics.cols.visits')
  const enquiries = t('showcase.analytics.cols.enquiries')
  const contactRate = t('showcase.analytics.cols.contactRate')
  // i18n-keys: controller.ecom.showcase.analytics.acquisition.drills.*
  const drillName = (id: Drill) => t(`showcase.analytics.acquisition.drills.${id}`)

  const paid = data.channels.filter(c => c.paid)
  const paidSessions = paid.reduce((s, c) => s + c.sessions, 0)
  const paidLeads = paid.reduce((s, c) => s + c.leads, 0)

  const channelCols: Col<ShowcaseChannelRow>[] = [
    {
      key: 'label',
      label: t('showcase.analytics.cols.channel'),
      sort: r => serverLabel(t, r.label),
      render: r => (
        <span className="flex items-center gap-1.5">
          {serverLabel(t, r.label)}
          {r.paid && <Badge tone="amber">{t('showcase.analytics.acquisition.paidBadge')}</Badge>}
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
    { key: 'new', label: t('showcase.analytics.cols.firstTime'), num: true, sort: r => r.newVisitors, render: r => count(r.newVisitors) },
    { key: 'conv', label: contactRate, num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 1) },
    {
      key: 'leads',
      label: enquiries,
      num: true,
      sort: r => r.leads,
      render: r => (
        <span className="flex flex-col items-end">
          {count(r.leads)}
          <Change cur={r.leads} prev={prev.get(r.channel)?.leads ?? 0} />
        </span>
      ),
    },
  ]

  const drillCols = (label: string): Col<ShowcaseDrillRow>[] => [
    { key: 'key', label, wrap: true, render: r => <span className="break-all">{r.key}</span>, sort: r => r.key },
    { key: 'sessions', label: visits, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'conv', label: contactRate, num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 1) },
    { key: 'leads', label: enquiries, num: true, sort: r => r.leads, render: r => count(r.leads) },
  ]

  const rows = { source: data.sourceMedium, campaign: data.campaigns, term: data.terms, content: data.contents, referrer: data.referrers }[drill]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="portal.showcase.analytics.acquisition.kpis">
        <Kpi key="visits" label={visits} value={count(totals.sessions)} />
        <Kpi key="enquiries" label={enquiries} value={count(totals.leads)} sub={t('showcase.analytics.acquisition.matched', { count: count(totals.linkedLeads) })} />
        <Kpi key="tagged" label={t('showcase.analytics.acquisition.tagged')} value={count(totals.taggedSessions)} sub={t('showcase.analytics.acquisition.taggedSub', { share: pct(ratio(totals.taggedSessions, totals.sessions), 0) })} />
        <Kpi key="paid_visits" label={t('showcase.analytics.acquisition.paidVisits')} value={count(paidSessions)} sub={t('showcase.analytics.acquisition.ofVisits', { share: pct(ratio(paidSessions, totals.sessions), 0) })} />
        <Kpi key="ad_enquiries" label={t('showcase.analytics.acquisition.adEnquiries')} value={count(paidLeads)} sub={t('showcase.analytics.acquisition.ofMatched', { share: pct(ratio(paidLeads, totals.linkedLeads), 0) })} />
        <Kpi key="channels" label={t('showcase.analytics.acquisition.channels')} value={count(data.channels.length)} delta={change(data.channels.length, data.previousChannels.length)} />
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.acquisition.charts" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
        <Section key="by_channel" title={t('showcase.analytics.byChannel')}>
          <Table rows={data.channels} cols={channelCols} rowKey={r => r.channel} empty={t('showcase.analytics.acquisition.noChannelData')} />
        </Section>

        <Section key="paid_trend" title={data.period.bucket === 'week' ? t('showcase.analytics.acquisition.paidByWeek') : t('showcase.analytics.acquisition.paidByDay')}>
          <GrowBars
            stacked
            rows={data.paidTrend}
            label={r => bucketLabel(r.bucket, data.period.bucket)}
            series={[
              { key: 'organic', label: t('showcase.analytics.acquisition.organicSeries'), color: CHART_MUTED },
              { key: 'paid', label: t('showcase.analytics.acquisition.paidSeries'), color: chartColor(4) },
            ]}
          />
        </Section>

        <Section key="drill_down" title={t('showcase.analytics.acquisition.drillDown')}>
          <div className="space-y-3">
            <Segmented<Drill> value={drill} onChange={setDrill} options={DRILLS.map(id => ({ value: id, label: drillName(id) }))} ariaLabel={t('showcase.analytics.acquisition.drillDown')} size="sm" wrap="rows" />
            {/* i18n-keys: controller.ecom.showcase.analytics.acquisition.drillEmpty.* */}
            <Table key={drill} rows={rows} cols={drillCols(drillName(drill))} rowKey={r => r.key} empty={t(`showcase.analytics.acquisition.drillEmpty.${drill}`)} />
          </div>
        </Section>
      </WidgetArea>

      <Note>{t('showcase.analytics.acquisition.note')}</Note>
    </div>
  )
}
