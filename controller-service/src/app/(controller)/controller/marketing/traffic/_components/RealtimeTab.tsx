'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Badge, Kpi, Section, Table, count, type Col } from '@/components/admin/channels/ui'
import { BarSeries, CHART_MUTED, HBars, chartColor } from '@/components/admin/traffic/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { formatDate } from '@jeffi/i18n'
import type { EcomRealtime } from '@controller/lib/marketing/ecom-traffic/types'
import { Note, countryName, serverLabel, type T } from './shared'

type Sess = EcomRealtime['sessions'][number]
type Ev = EcomRealtime['events'][number]

const ago = (t: T, iso: string, now: string) => {
  const m = Math.max(0, Math.round((Date.parse(now) - Date.parse(iso)) / 60000))
  return m === 0 ? t('traffic.realtime.now') : m < 60 ? t('traffic.realtime.minutesAgo', { count: m }) : t('traffic.realtime.hoursAgo', { count: Math.floor(m / 60) })
}

// Event types, to their catalog keys.
const EVENT_KEYS: Record<string, string> = { click: 'tapped', signup: 'signup', apply: 'apply', checkout: 'checkout', purchase: 'purchase' }

export default function RealtimeTab({ data }: { data: EcomRealtime }) {
  const t = useTranslations('controller.marketing')
  const locale = useLocale()
  const cameFrom = t('traffic.cols.cameFrom')
  const last30 = t('traffic.realtime.last30')
  // i18n-keys: controller.marketing.traffic.realtime.events.*
  const eventText = (r: Ev) => (EVENT_KEYS[r.type] ? t(`traffic.realtime.events.${EVENT_KEYS[r.type]}`) : r.type)
  const sessCols: Col<Sess>[] = [
    {
      key: 'source',
      wrap: true,
      label: cameFrom,
      render: r => (
        <span className="flex flex-col">
          <span className="break-all">{serverLabel(t, r.source)}</span>
          <span className="text-xs text-foreground-muted">{serverLabel(t, r.channel)}</span>
        </span>
      ),
    },
    { key: 'path', wrap: true, label: t('traffic.realtime.cols.landedOn'), render: r => <span className="break-all">{r.path}</span> },
    { key: 'device', label: t('traffic.cols.device'), render: r => `${serverLabel(t, r.device)}${r.country ? ` · ${countryName(t, locale, r.country)}` : ''}` },
    { key: 'scroll', label: t('traffic.realtime.cols.seen'), num: true, sort: r => r.scroll, render: r => `${r.scroll}%` },
    {
      key: 'did',
      label: t('traffic.realtime.cols.did'),
      render: r =>
        r.signedUp || r.subscribed ? (
          <span className="flex gap-1">
            {r.signedUp && <Badge tone="amber">{t('traffic.realtime.signedUp')}</Badge>}
            {r.subscribed && <Badge tone="green">{t('traffic.realtime.paid')}</Badge>}
          </span>
        ) : (
          '-'
        ),
    },
    { key: 'seen', label: t('traffic.realtime.cols.lastSeen'), num: true, sort: r => r.lastSeen, render: r => ago(t, r.lastSeen, data.at) },
  ]
  const evCols: Col<Ev>[] = [
    { key: 'what', label: t('traffic.realtime.cols.what'), render: eventText },
    { key: 'path', label: t('traffic.realtime.cols.page'), render: r => r.path || '-' },
    { key: 'at', label: t('traffic.realtime.cols.when'), num: true, render: r => ago(t, r.at, data.at) },
  ]
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="console.marketing.traffic.realtime.kpis">
        <Kpi key="visitors_now" label={t('traffic.realtime.visitorsNow')} value={count(data.activeSessions)} sub={last30} highlight />
        <Kpi key="page_views" label={t('traffic.cols.pageViews')} value={count(data.pageviews)} sub={last30} />
        <Kpi key="signups" label={t('traffic.cols.signups')} value={count(data.sessions.filter(s => s.signedUp).length)} sub={last30} />
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.realtime.trend" kind="blocks" cols={1}>
        <Section key="per_minute" title={t('traffic.realtime.perMinute')}>
          <BarSeries rows={data.perMinute} label={r => r.minute} series={[{ key: 'views', label: t('traffic.cols.views'), color: chartColor(2) }]} height={100} />
        </Section>
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.realtime.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section key="where_from" title={t('traffic.realtime.whereFrom')}>
          <HBars empty={t('traffic.realtime.nobody')} color={CHART_MUTED} rows={data.sources.map(s => ({ key: s.key, label: serverLabel(t, s.key), value: s.sessions }))} />
        </Section>
        <Section key="what_did" title={t('traffic.realtime.whatDid')}>
          <Table rows={data.events} cols={evCols} rowKey={r => `${r.at}|${r.type}|${r.path}`} empty={t('traffic.realtime.noActivity')} />
        </Section>
      </WidgetArea>

      <Section title={t('traffic.realtime.visitors30')}>
        <Table rows={data.sessions} cols={sessCols} rowKey={r => r.sessionId} empty={t('traffic.realtime.noVisits30')} />
      </Section>
      <Note>{t('traffic.realtime.refreshNote', { time: formatDate(data.at, locale, { dateStyle: 'medium', timeStyle: 'short' }) || '-' })}</Note>
    </div>
  )
}
