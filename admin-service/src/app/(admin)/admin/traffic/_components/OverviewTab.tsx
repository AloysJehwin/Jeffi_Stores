'use client'

import { useTranslations } from 'next-intl'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import { Kpi, Section, change, pct, Empty } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { AttentionList } from '@/components/admin/overview/kit'
import type { OverviewData } from '@/lib/traffic/types'
import { BarSeries, HBars } from '@/components/admin/traffic/charts'
import { rateText, ratio, toAttention, useBucketLabel, useChannelLabel } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export default function OverviewTab({ data }: { data: OverviewData }) {
  const t = useTranslations('admin.marketing')
  const { count, money } = useStoreKpiFormats()
  const bucketLabel = useBucketLabel()
  const channelLabel = useChannelLabel()
  const c = data.current
  const p = data.previous
  if (c.sessions === 0 && c.orders === 0)
    return <Empty msg={t('traffic.overview.empty')} />

  const pps = ratio(c.pageviews, c.sessions)
  const prevPps = ratio(p.pageviews, p.sessions)
  const bounce = ratio(c.bounces, c.sessions)
  const prevBounce = ratio(p.bounces, p.sessions)
  const conv = ratio(c.convertedSessions, c.sessions)
  const prevConv = ratio(p.convertedSessions, p.sessions)
  const rps = ratio(c.revenue, c.sessions)
  const prevRps = ratio(p.revenue, p.sessions)
  const d = (a: number | null, b: number | null) => (a == null || b == null ? null : change(a, b))

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.overview.kpis">
        <Kpi label={t('traffic.kpi.visitors')} value={count(c.visitors)} delta={change(c.visitors, p.visitors)} sub={t('traffic.overview.visitorsSub')} />
        <Kpi label={t('traffic.columns.sessions')} value={count(c.sessions)} delta={change(c.sessions, p.sessions)} />
        <Kpi label={t('traffic.kpi.pageviews')} value={count(c.pageviews)} delta={change(c.pageviews, p.pageviews)} />
        <Kpi label={t('traffic.kpi.pagesPerSession')} value={pps == null ? '-' : pps.toFixed(1)} delta={d(pps, prevPps)} />
        <Kpi label={t('traffic.kpi.bounceRate')} value={pct(bounce)} delta={d(bounce, prevBounce)} invert sub={t('traffic.overview.bounceSub')} />
        <Kpi label={t('traffic.columns.ordersTracked')} value={count(c.trackedOrders)} delta={change(c.trackedOrders, p.trackedOrders)} sub={t('traffic.overview.onlineOrdersInAll', { count: count(c.orders) })} />
        <Kpi label={t('traffic.columns.conversion')} value={pct(conv, 2)} delta={d(conv, prevConv)} highlight sub={t('traffic.overview.conversionSub')} />
        <Kpi label={t('traffic.columns.revenue')} value={money(c.revenue)} delta={change(c.revenue, p.revenue)} sub={t('traffic.kpi.onlineOrders')} />
        <Kpi label={t('traffic.kpi.revenuePerSession')} value={money(rps, 2)} delta={d(rps, prevRps)} />
      </WidgetArea>

      <WidgetArea area="traffic.overview.attention" kind="blocks" cols={1}>
      <AttentionList items={toAttention(data.attention)} />
      </WidgetArea>

      <WidgetArea area="traffic.overview.trend" kind="blocks" cols={1}>
      <Section title={t(data.period.bucket === 'week' ? 'traffic.sections.sessionsOrdersByWeek' : 'traffic.sections.sessionsOrdersByDay')}>
        <BarSeries
          rows={data.trend}
          label={r => bucketLabel(r.bucket, data.period.bucket)}
          series={[
            { key: 'sessions', label: t('traffic.columns.sessions'), color: 'rgba(148,163,184,0.7)' },
            { key: 'orders', label: t('traffic.kpi.onlineOrders'), color: '#84cc16' },
          ]}
        />
      </Section>
      </WidgetArea>

      <WidgetArea area="traffic.overview.charts" kind="blocks" cols={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 max-md:gap-4">
        <Section title={t('traffic.sections.topSources')}>
          <HBars
            empty={t('traffic.noSessionsYet')}
            rows={data.topSources.map(s => ({
              key: s.channel,
              label: channelLabel(s.label, s.channel),
              value: s.sessions,
              right: `${count(s.sessions)} · ${rateText(s.convertedSessions, s.sessions)}`,
            }))}
          />
        </Section>
        <Section title={t('traffic.sections.topLanding')}>
          <HBars
            empty={t('traffic.noSessionsYet')}
            color="rgba(59,130,246,0.6)"
            rows={data.topLanding.map(l => ({
              key: l.path,
              label: l.path,
              value: l.sessions,
              right: `${count(l.sessions)} · ${rateText(l.convertedSessions, l.sessions)}`,
            }))}
          />
        </Section>
        <Section title={t('traffic.sections.topProducts')}>
          <HBars
            empty={t('traffic.overview.noProductViews')}
            color="rgba(168,85,247,0.6)"
            rows={data.topProducts.map(p => ({
              key: p.productId,
              title: p.name,
              label: (
                <ProductLink productId={p.productId} name={p.name} className="hover:text-accent-600">
                  {p.name}
                </ProductLink>
              ),
              value: p.views,
            }))}
          />
        </Section>
      </WidgetArea>
      <p className="text-xs text-foreground-muted">
        {t('traffic.overview.note')}
      </p>
    </div>
  )
}
