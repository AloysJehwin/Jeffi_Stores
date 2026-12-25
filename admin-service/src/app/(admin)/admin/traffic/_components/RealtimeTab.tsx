'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { Badge, Kpi, Section, type Col } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { RealtimeData } from '@/lib/traffic/types'
import { ap } from '@/lib/shared/admin-path'
import { BarSeries, HBars } from '@/components/admin/traffic/charts'
import { Note, useChannelLabel, useValueLabel } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

type Sess = RealtimeData['sessions'][number]
type Order = RealtimeData['orders'][number]

const minutesSince = (iso: string, now: string) => Math.max(0, Math.round((Date.parse(now) - Date.parse(iso)) / 60000))

export default function RealtimeTab({ data }: { data: RealtimeData }) {
  const t = useTranslations('admin.marketing')
  const tk = useTranslations('admin.kit')
  const { count, money, when } = useStoreKpiFormats()
  const channelLabel = useChannelLabel()
  const valueLabel = useValueLabel()
  const ago = (iso: string, now: string) => {
    const minutes = minutesSince(iso, now)
    return minutes === 0 ? t('traffic.realtime.now') : t('traffic.realtime.minutesAgo', { minutes })
  }
  const sessCols: Col<Sess>[] = [
    { key: 'path', label: t('traffic.columns.currentPage'), render: r => <span className="break-all">{r.path}</span> },
    { key: 'source', wrap: true, label: t('traffic.columns.source'), render: r => (
      <span className="flex flex-col">
        {r.source}
        <span className="text-xs text-foreground-muted">{channelLabel(r.channel)}</span>
      </span>
    ) },
    { key: 'device', label: t('traffic.columns.device'), render: r => valueLabel(r.device) },
    { key: 'pv', label: t('traffic.columns.pages'), num: true, sort: r => r.pageviews, render: r => count(r.pageviews) },
    { key: 'seen', label: t('traffic.columns.lastSeen'), num: true, sort: r => r.lastSeen, render: r => ago(r.lastSeen, data.at) },
  ]
  const orderCols: Col<Order>[] = [
    { key: 'no', label: t('traffic.columns.order'), render: r => <Link href={ap(`/admin/orders/${r.id}`)} className="hover:text-accent-600"><Ltr>{r.orderNumber}</Ltr></Link> },
    { key: 'total', label: t('traffic.columns.total'), num: true, render: r => money(r.total) },
    { key: 'status', label: t('traffic.columns.status'), render: r => <Badge tone={r.paymentStatus === 'paid' ? 'green' : 'muted'}>{codeLabel(tk, 'codes.orderStatus', r.status)} · {codeLabel(tk, 'codes.paymentStatus', r.paymentStatus)}</Badge> },
    { key: 'source', wrap: true, label: t('traffic.columns.source'), render: r => r.source },
    { key: 'at', label: t('traffic.columns.placed'), render: r => when(r.createdAt) },
  ]
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.realtime.kpis">
        <Kpi label={t('traffic.sections.activeSessions')} value={count(data.activeSessions)} sub={t('traffic.realtime.last30')} highlight />
        <Kpi label={t('traffic.kpi.pageviews')} value={count(data.pageviews)} sub={t('traffic.realtime.last30')} />
        <Kpi label={t('traffic.columns.orders')} value={count(data.orders.length)} sub={t('traffic.realtime.lastHour')} />
        <Kpi label={t('traffic.kpi.orderValue')} value={money(data.orders.reduce((s, o) => s + o.total, 0))} sub={t('traffic.realtime.lastHour')} />
      </WidgetArea>

      <WidgetArea area="traffic.realtime.trend" kind="blocks" cols={1}>
      <Section title={t('traffic.sections.pageViewsPerMinute')}>
        <BarSeries rows={data.perMinute} label={r => r.minute} series={[{ key: 'views', label: t('traffic.columns.views'), color: '#84cc16' }]} height={100} />
      </Section>
      </WidgetArea>

      <WidgetArea area="traffic.realtime.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section title={t('traffic.sections.pagesBeingViewed')}>
          <HBars empty={t('traffic.realtime.noBrowsing')} rows={data.pages.map(p => ({ key: p.path, label: p.path, value: p.sessions }))} />
        </Section>
        <Section title={t('traffic.sections.cameFrom')}>
          <HBars empty={t('traffic.realtime.noBrowsing')} color="rgba(148,163,184,0.7)" rows={data.sources.map(s => ({ key: s.key, label: s.key, value: s.sessions }))} />
        </Section>
      </WidgetArea>

      <Section title={t('traffic.sections.activeSessions')}>
        <Table rows={data.sessions} cols={sessCols} rowKey={r => r.sessionId} empty={t('traffic.realtime.noActive')} />
      </Section>

      <Section title={t('traffic.sections.ordersLastHour')}>
        <Table rows={data.orders} cols={orderCols} rowKey={r => r.id} empty={t('traffic.realtime.noOrders')} />
      </Section>
      <Note>{t('traffic.realtime.footer', { time: when(data.at) })}</Note>
    </div>
  )
}
