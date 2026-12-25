'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Badge, Kpi, Section, Table, count, type Col } from '@/components/admin/channels/ui'
import { CHART_MUTED, chartColor } from '@/components/admin/traffic/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { GrowBars, GrowHBars } from './charts'
import type { ShowcaseRealtime } from '@/lib/traffic/showcase-types'
import { Note, countryName, serverLabel, targetLabel, whenText, type T } from './shared'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'

type Sess = ShowcaseRealtime['sessions'][number]
type Ev = ShowcaseRealtime['events'][number]
type Lead = ShowcaseRealtime['leads'][number]

const ago = (t: T, iso: string, now: string) => {
  const m = Math.max(0, Math.round((Date.parse(now) - Date.parse(iso)) / 60000))
  return m === 0 ? t('showcase.analytics.realtime.now') : m < 60 ? t('showcase.analytics.realtime.minutesAgo', { count: m }) : t('showcase.analytics.realtime.hoursAgo', { count: Math.floor(m / 60) })
}

// Event types, to their catalog keys.
const EVENT_KEYS: Record<string, string> = { click: 'tapped', form_start: 'formStart', form_submit: 'formSubmit' }

export default function RealtimeTab({ data }: { data: ShowcaseRealtime }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const enquiries = t('showcase.analytics.cols.enquiries')
  const cameFrom = t('showcase.analytics.cols.cameFrom')
  const contactTaps = t('showcase.analytics.cols.contactTaps')
  const last30 = t('showcase.analytics.realtime.last30')
  // English reads "Tapped call", so the kind is lowercased there only.
  const kind = (target: string) => (locale === 'en' ? targetLabel(t, target).toLowerCase() : targetLabel(t, target))
  // i18n-keys: controller.ecom.showcase.analytics.realtime.events.*
  const eventText = (r: Ev) => {
    if (r.type === 'click' && r.target) return t('showcase.analytics.realtime.events.tappedTarget', { target: kind(r.target) })
    return EVENT_KEYS[r.type] ? t(`showcase.analytics.realtime.events.${EVENT_KEYS[r.type]}`) : r.type
  }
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
    { key: 'device', label: t('showcase.analytics.cols.device'), render: r => `${serverLabel(t, r.device)}${r.country ? ` · ${countryName(t, locale, r.country)}` : ''}` },
    { key: 'scroll', label: t('showcase.analytics.realtime.cols.seen'), num: true, sort: r => r.scroll, render: r => `${r.scroll}%` },
    {
      key: 'did',
      label: t('showcase.analytics.realtime.cols.did'),
      render: r =>
        r.contacted || r.formStarted ? (
          <span className="flex gap-1">
            {r.contacted && <Badge tone="green">{t('showcase.analytics.realtime.tappedContact')}</Badge>}
            {r.formStarted && <Badge tone="amber">{t('showcase.analytics.realtime.form')}</Badge>}
          </span>
        ) : (
          '-'
        ),
    },
    { key: 'seen', label: t('showcase.analytics.realtime.cols.lastSeen'), num: true, sort: r => r.lastSeen, render: r => ago(t, r.lastSeen, data.at) },
  ]
  const evCols: Col<Ev>[] = [
    { key: 'what', label: t('showcase.analytics.realtime.cols.what'), render: eventText },
    { key: 'label', label: t('showcase.analytics.realtime.cols.detail'), render: r => r.label || '-' },
    { key: 'at', label: t('showcase.analytics.realtime.cols.when'), num: true, render: r => ago(t, r.at, data.at) },
  ]
  const leadCols: Col<Lead>[] = [
    { key: 'name', label: t('showcase.analytics.cols.from'), render: r => r.name },
    { key: 'channel', label: cameFrom, render: r => (r.channel ? serverLabel(t, r.channel) : <span className="text-foreground-muted">{t('showcase.analytics.notLinked')}</span>) },
    { key: 'at', label: t('showcase.analytics.cols.received'), render: r => whenText(r.createdAt, locale, zone) },
  ]
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="portal.showcase.analytics.realtime.kpis">
        <Kpi key="visitors_now" label={t('showcase.analytics.realtime.visitorsNow')} value={count(data.activeSessions)} sub={last30} highlight />
        <Kpi key="page_views" label={t('showcase.analytics.cols.pageViews')} value={count(data.pageviews)} sub={last30} />
        <Kpi key="contact_taps" label={contactTaps} value={count(data.sessions.filter(s => s.contacted).length)} sub={last30} />
        <Kpi key="enquiries" label={enquiries} value={count(data.leads.length)} sub={t('showcase.analytics.realtime.last24')} />
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.realtime.trend" kind="blocks" cols={1} className="max-md:space-y-4">
        <Section key="per_minute" title={t('showcase.analytics.realtime.perMinute')}>
          <GrowBars rows={data.perMinute} label={r => r.minute} series={[{ key: 'views', label: t('showcase.analytics.cols.views'), color: chartColor(2) }]} height={100} />
        </Section>
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.realtime.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section key="where_from" title={t('showcase.analytics.realtime.whereFrom')}>
          <GrowHBars empty={t('showcase.analytics.realtime.nobody')} color={CHART_MUTED} rows={data.sources.map(s => ({ key: s.key, label: serverLabel(t, s.key), value: s.sessions }))} />
        </Section>
        <Section key="what_did" title={t('showcase.analytics.realtime.whatDid')}>
          <Table rows={data.events} cols={evCols} rowKey={r => `${r.at}|${r.type}|${r.target}|${r.label}`} empty={t('showcase.analytics.realtime.noActivity')} />
        </Section>
      </WidgetArea>

      <Section title={t('showcase.analytics.realtime.visitors30')}>
        <Table rows={data.sessions} cols={sessCols} rowKey={r => r.sessionId} empty={t('showcase.analytics.realtime.noVisits30')} />
      </Section>

      <Section title={t('showcase.analytics.realtime.enquiries24')}>
        <Table rows={data.leads} cols={leadCols} rowKey={r => r.id} empty={t('showcase.analytics.realtime.noEnquiries24')} />
      </Section>
      <Note>{t('showcase.analytics.realtime.refreshNote', { time: whenText(data.at, locale, zone) })}</Note>
    </div>
  )
}
