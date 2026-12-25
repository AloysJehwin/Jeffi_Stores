'use client'

import { useTranslations } from 'next-intl'
import { Empty, Kpi, Section, change, count, pct } from '@/components/admin/channels/ui'
import { AttentionList } from '@/components/admin/overview/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { BarSeries, CHART_MUTED, HBars, chartColor } from '@/components/admin/traffic/charts'
import type { EcomOverview } from '@controller/lib/marketing/ecom-traffic/types'
import { Note, duration, rateText, ratio, serverLabel, useBucketLabel } from './shared'

/** The needs-attention items, worded from their key and params (the report's English is the fallback). */
export function useAttention(items: EcomOverview['attention']) {
  const t = useTranslations('controller.marketing')
  // i18n-keys: controller.marketing.traffic.attention.*
  return items.map(a => {
    const key = a.key.replace(/^paid-no-signups-.*/, 'paid-no-signups')
    const has = ['no-signups', 'signup-rate-down', 'paid-no-signups', 'pricing-bounce', 'checkout-abandoned'].includes(key)
    return has ? { ...a, title: t(`traffic.attention.${key}.title`, a.params), sub: t(`traffic.attention.${key}.sub`) } : a
  })
}

export default function OverviewTab({ data }: { data: EcomOverview }) {
  const t = useTranslations('controller.marketing')
  const bucketText = useBucketLabel()
  const attention = useAttention(data.attention)
  const c = data.current
  const p = data.previous
  if (c.sessions === 0) return <Empty msg={t('traffic.overview.empty')} />

  const visits = t('traffic.cols.visits')
  const signups = t('traffic.cols.signups')
  const d = (a: number | null, b: number | null) => (a == null || b == null ? null : change(a, b))
  const engaged = ratio(c.engagedSessions, c.sessions)
  const prevEngaged = ratio(p.engagedSessions, p.sessions)
  const time = ratio(c.engagedMs, c.sessions)
  const prevTime = ratio(p.engagedMs, p.sessions)
  const scroll = ratio(c.scrollSum, c.sessions)
  const prevScroll = ratio(p.scrollSum, p.sessions)
  const conv = ratio(c.signups, c.sessions)
  const prevConv = ratio(p.signups, p.sessions)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="console.marketing.traffic.overview.kpis">
        <Kpi key="visitors" label={t('traffic.cols.visitors')} value={count(c.visitors)} delta={change(c.visitors, p.visitors)} sub={t('traffic.overview.visitorsSub')} />
        <Kpi key="visits" label={visits} value={count(c.sessions)} delta={change(c.sessions, p.sessions)} sub={t('traffic.overview.firstTime', { count: count(c.newVisitors) })} />
        <Kpi key="page_views" label={t('traffic.cols.pageViews')} value={count(c.pageviews)} delta={change(c.pageviews, p.pageviews)} />
        <Kpi key="engaged_visits" label={t('traffic.overview.engagedVisits')} value={pct(engaged, 0)} delta={d(engaged, prevEngaged)} sub={t('traffic.overview.engagedSub')} />
        <Kpi key="time_on_page" label={t('traffic.overview.timeOnPage')} value={duration(t, time)} delta={d(time, prevTime)} sub={t('traffic.overview.timeOnPageSub')} />
        <Kpi key="page_seen" label={t('traffic.overview.pageSeen')} value={scroll == null ? '-' : `${Math.round(scroll)}%`} delta={d(scroll, prevScroll)} sub={t('traffic.overview.pageSeenSub')} />
        <Kpi key="signups" label={signups} value={count(c.signups)} delta={change(c.signups, p.signups)} sub={t('traffic.overview.signupsSub')} />
        <Kpi key="subscribers" label={t('traffic.cols.subscribers')} value={count(c.subscribers)} delta={change(c.subscribers, p.subscribers)} sub={t('traffic.overview.subscribersSub')} />
        <Kpi key="signup_rate" label={t('traffic.cols.signupRate')} value={pct(conv, 1)} delta={d(conv, prevConv)} highlight sub={t('traffic.overview.signupRateSub')} />
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.overview.trend" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
        <AttentionList key="attention" items={attention} title={t('traffic.needsAttention')} empty={t('traffic.nothingNeedsAttention')} />

        <Section key="trend" title={data.period.bucket === 'week' ? t('traffic.overview.byWeek') : t('traffic.overview.byDay')}>
          <BarSeries
            rows={data.trend}
            label={r => bucketText(r.bucket, data.period.bucket)}
            series={[
              { key: 'sessions', label: visits, color: CHART_MUTED },
              { key: 'signups', label: signups, color: chartColor(2) },
            ]}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.overview.charts" kind="blocks" cols={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 max-md:gap-4">
        <Section key="top_sources" title={t('traffic.overview.topSources')}>
          <HBars
            empty={t('traffic.noVisitsYet')}
            rows={data.topSources.map(s => ({ key: s.channel, label: serverLabel(t, s.label), value: s.sessions, right: `${count(s.sessions)} · ${rateText(s.signups, s.sessions)}` }))}
          />
        </Section>
        <Section key="top_pages" title={t('traffic.overview.topPages')}>
          <HBars
            empty={t('traffic.overview.noPageViews')}
            color={chartColor(1)}
            rows={data.topPages.map(r => ({ key: r.path, label: r.path, value: r.views, right: t('traffic.overview.pagesRight', { views: count(r.views), visits: count(r.sessions) }) }))}
          />
        </Section>
        <Section key="referrers" title={t('traffic.overview.referrers')}>
          <HBars
            empty={t('traffic.overview.noReferrers')}
            color={chartColor(3)}
            rows={data.topReferrers.map(r => ({ key: r.key, label: r.key, value: r.sessions, right: t('traffic.overview.referrersRight', { visits: count(r.sessions), signups: count(r.signups) }) }))}
          />
        </Section>
      </WidgetArea>
      <Note>{t('traffic.overview.note')}</Note>
    </div>
  )
}
