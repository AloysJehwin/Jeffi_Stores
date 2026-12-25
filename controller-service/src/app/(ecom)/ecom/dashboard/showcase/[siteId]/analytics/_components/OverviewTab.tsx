'use client'

import { useTranslations } from 'next-intl'
import { Empty, Kpi, Section, change, count, pct } from '@/components/admin/channels/ui'
import { AttentionList } from '@/components/admin/overview/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { CHART_MUTED, chartColor } from '@/components/admin/traffic/charts'
import { GrowBars, GrowHBars } from './charts'
import type { ShowcaseOverview } from '@/lib/traffic/showcase-types'
import { Note, bucketLabel, duration, rateText, ratio, serverLabel, targetLabel } from './shared'

export default function OverviewTab({ data }: { data: ShowcaseOverview }) {
  const t = useTranslations('controller.ecom')
  const c = data.current
  const p = data.previous
  if (c.sessions === 0 && c.leads === 0)
    return <Empty msg={t('showcase.analytics.overview.empty')} />

  const visits = t('showcase.analytics.cols.visits')
  const enquiries = t('showcase.analytics.cols.enquiries')
  const contactTaps = t('showcase.analytics.cols.contactTaps')

  const d = (a: number | null, b: number | null) => (a == null || b == null ? null : change(a, b))
  const engaged = ratio(c.engagedSessions, c.sessions)
  const prevEngaged = ratio(p.engagedSessions, p.sessions)
  const time = ratio(c.engagedMs, c.sessions)
  const prevTime = ratio(p.engagedMs, p.sessions)
  const scroll = ratio(c.scrollSum, c.sessions)
  const prevScroll = ratio(p.scrollSum, p.sessions)
  const conv = ratio(c.convertedSessions, c.sessions)
  const prevConv = ratio(p.convertedSessions, p.sessions)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="portal.showcase.analytics.overview.kpis">
        <Kpi key="visitors" label={t('showcase.analytics.cols.visitors')} value={count(c.visitors)} delta={change(c.visitors, p.visitors)} sub={t('showcase.analytics.overview.visitorsSub')} />
        <Kpi key="visits" label={visits} value={count(c.sessions)} delta={change(c.sessions, p.sessions)} sub={t('showcase.analytics.overview.firstTime', { count: count(c.newVisitors) })} />
        <Kpi key="page_views" label={t('showcase.analytics.cols.pageViews')} value={count(c.pageviews)} delta={change(c.pageviews, p.pageviews)} />
        <Kpi key="engaged_visits" label={t('showcase.analytics.overview.engagedVisits')} value={pct(engaged, 0)} delta={d(engaged, prevEngaged)} sub={t('showcase.analytics.overview.engagedSub')} />
        <Kpi key="time_on_page" label={t('showcase.analytics.overview.timeOnPage')} value={duration(t, time)} delta={d(time, prevTime)} sub={t('showcase.analytics.overview.timeOnPageSub')} />
        <Kpi key="page_seen" label={t('showcase.analytics.overview.pageSeen')} value={scroll == null ? '-' : `${Math.round(scroll)}%`} delta={d(scroll, prevScroll)} sub={t('showcase.analytics.overview.pageSeenSub')} />
        <Kpi key="enquiries" label={enquiries} value={count(c.leads)} delta={change(c.leads, p.leads)} sub={data.unreadLeads ? t('showcase.analytics.overview.waiting', { count: count(data.unreadLeads) }) : t('showcase.analytics.overview.fromForm')} />
        <Kpi key="contact_taps" label={contactTaps} value={count(c.contactSessions)} delta={change(c.contactSessions, p.contactSessions)} sub={t('showcase.analytics.overview.contactTapsSub')} />
        <Kpi key="contact_rate" label={t('showcase.analytics.cols.contactRate')} value={pct(conv, 1)} delta={d(conv, prevConv)} highlight sub={t('showcase.analytics.overview.contactRateSub')} />
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.overview.trend" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
        <AttentionList key="attention" items={data.attention} title={t('showcase.analytics.needsAttention')} empty={t('showcase.analytics.nothingNeedsAttention')} />

        <Section key="trend" title={data.period.bucket === 'week' ? t('showcase.analytics.overview.byWeek') : t('showcase.analytics.overview.byDay')}>
          <GrowBars
            rows={data.trend}
            label={r => bucketLabel(r.bucket, data.period.bucket)}
            series={[
              { key: 'sessions', label: visits, color: CHART_MUTED },
              { key: 'contacts', label: contactTaps, color: chartColor(1) },
              { key: 'leads', label: enquiries, color: chartColor(2) },
            ]}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.overview.charts" kind="blocks" cols={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 max-md:gap-4">
        <Section key="top_sources" title={t('showcase.analytics.overview.topSources')}>
          <GrowHBars
            empty={t('showcase.analytics.noVisitsYet')}
            rows={data.topSources.map(s => ({ key: s.channel, label: serverLabel(t, s.label), value: s.sessions, right: `${count(s.sessions)} · ${rateText(s.convertedSessions, s.sessions)}` }))}
          />
        </Section>
        <Section key="taps" title={t('showcase.analytics.overview.tapsTitle')}>
          <GrowHBars
            empty={t('showcase.analytics.overview.noTaps')}
            color={chartColor(1)}
            rows={data.clicks.map(k => ({ key: k.target, label: targetLabel(t, k.target), value: k.clicks, right: t('showcase.analytics.overview.tapsRight', { taps: count(k.clicks), visits: count(k.sessions) }) }))}
          />
        </Section>
        <Section key="referrers" title={t('showcase.analytics.overview.referrers')}>
          <GrowHBars
            empty={t('showcase.analytics.overview.noReferrers')}
            color={chartColor(3)}
            rows={data.topReferrers.map(r => ({ key: r.key, label: r.key, value: r.sessions, right: t('showcase.analytics.overview.referrersRight', { visits: count(r.sessions), enquiries: count(r.leads) }) }))}
          />
        </Section>
      </WidgetArea>
      <Note>{t('showcase.analytics.overview.note')}</Note>
    </div>
  )
}
