'use client'

import Link from 'next/link'
import { Download, Inbox } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { Badge, Kpi, Section, Table, btnGhost, change, count, type Col } from '@/components/admin/channels/ui'
import { chartColor } from '@/components/admin/traffic/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { GrowBars, GrowHBars } from './charts'
import type { LeadRow, ShowcaseLeads } from '@/lib/traffic/showcase-types'
import { Note, bucketLabel, countryName, rateText, serverLabel, whenText } from './shared'
import Truncate from '../../../Truncate'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'

/** The report's key for leads with no matched visit. */
const UNLINKED = 'Not linked to a visit'

/** `asIs`: the keys are the visitor's own tags, never translated. */
function Breakdown({ title, rows, color, empty, asIs }: { title: string; rows: { key: string; leads: number }[]; color?: string; empty: string; asIs?: boolean }) {
  const t = useTranslations('controller.ecom')
  const name = (k: string) => (asIs ? k : serverLabel(t, k))
  return (
    <Section title={title}>
      <GrowHBars empty={empty} color={color} rows={rows.map(r => ({ key: r.key, label: r.key === UNLINKED ? <span className="text-foreground-muted">{name(r.key)}</span> : name(r.key), value: r.leads }))} />
    </Section>
  )
}

export default function LeadsTab({ data, csvHref, inboxHref }: { data: ShowcaseLeads; csvHref: string; inboxHref: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const totals = data.totals
  const enquiries = t('showcase.analytics.cols.enquiries')
  const device = t('showcase.analytics.cols.device')
  const cameFrom = t('showcase.analytics.cols.cameFrom')
  const noneInPeriod = t('showcase.analytics.leads.empty')
  const cols: Col<LeadRow>[] = [
    { key: 'at', label: t('showcase.analytics.cols.received'), sort: r => r.createdAt, render: r => whenText(r.createdAt, locale, zone) },
    {
      key: 'who',
      wrap: true,
      label: t('showcase.analytics.cols.from'),
      sort: r => r.name.toLowerCase(),
      render: r => (
        <span className="flex flex-col">
          <span className="break-words font-medium text-foreground">{r.name}</span>
          <span className="break-all text-xs text-foreground-muted">{[r.phone, r.email].filter(Boolean).join(' · ') || '-'}</span>
        </span>
      ),
    },
    { key: 'msg', label: t('showcase.analytics.cols.message'), render: r => <span className="block max-w-[22rem] truncate text-foreground-secondary" title={r.message ?? ''}>{r.message || '-'}</span> },
    {
      key: 'channel',
      label: cameFrom,
      sort: r => r.channel ?? '',
      render: r =>
        r.channel ? (
          <span className="flex flex-col">
            {serverLabel(t, r.channel)}
            <span className="text-xs text-foreground-muted break-all">{[r.source && serverLabel(t, r.source), r.campaign].filter(Boolean).join(' · ')}</span>
          </span>
        ) : (
          <span className="text-foreground-muted">{t('showcase.analytics.notLinked')}</span>
        ),
    },
    { key: 'device', label: device, sort: r => r.device ?? '', render: r => (r.device ? `${serverLabel(t, r.device)}${r.country ? ` · ${countryName(t, locale, r.country)}` : ''}` : '-') },
    { key: 'status', label: t('showcase.analytics.cols.status'), sort: r => (r.readAt ? 1 : 0), render: r => <Badge tone={r.readAt ? 'muted' : 'amber'}>{r.readAt ? t('showcase.analytics.leads.handled') : t('showcase.analytics.leads.new')}</Badge> },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="portal.showcase.analytics.leads.kpis">
        <Kpi key="enquiries" label={enquiries} value={count(totals.leads)} delta={change(totals.leads, totals.previous)} highlight />
        <Kpi key="waiting" label={t('showcase.analytics.leads.waiting')} value={count(totals.unread)} sub={t('showcase.analytics.leads.waitingSub')} href={inboxHref} />
        <Kpi key="form_rate" label={t('showcase.analytics.leads.formRate')} value={rateText(totals.linked, totals.sessions, 1)} sub={t('showcase.analytics.leads.ofVisits', { count: count(totals.linked), total: count(totals.sessions) })} />
        <Kpi key="contact_taps" label={t('showcase.analytics.cols.contactTaps')} value={count(totals.contactSessions)} sub={t('showcase.analytics.leads.contactTapsSub')} />
        <Kpi key="matched" label={t('showcase.analytics.leads.matched')} value={rateText(totals.linked, totals.leads, 0)} sub={t('showcase.analytics.leads.ofEnquiries', { count: count(totals.linked), total: count(totals.leads) })} />
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.leads.trend" kind="blocks" cols={1} className="max-md:space-y-4">
        <Section key="by_day" title={data.period.bucket === 'week' ? t('showcase.analytics.leads.byWeek') : t('showcase.analytics.leads.byDay')}>
          <GrowBars rows={data.trend} label={r => bucketLabel(r.bucket, data.period.bucket)} series={[{ key: 'leads', label: enquiries, color: chartColor(2) }]} />
        </Section>
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.leads.breakdown" kind="blocks" cols={2} className="grid grid-cols-1 md:grid-cols-2 gap-5 max-md:gap-4">
        <Breakdown key="by_channel" title={t('showcase.analytics.byChannel')} rows={data.byChannel} empty={noneInPeriod} />
        <Breakdown key="by_source" title={t('showcase.analytics.leads.bySource')} rows={data.bySource} color={chartColor(1)} empty={noneInPeriod} />
        <Breakdown key="by_campaign" title={t('showcase.analytics.leads.byCampaign')} rows={data.byCampaign} color={chartColor(4)} empty={t('showcase.analytics.leads.emptyCampaign')} asIs />
        <Breakdown key="by_device" title={t('showcase.analytics.byDevice')} rows={data.byDevice} color={chartColor(3)} empty={noneInPeriod} />
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.leads.hours" kind="blocks" cols={1} className="max-md:space-y-4">
        <Section key="by_hour" title={t('showcase.analytics.leads.byHour')}>
          <GrowBars rows={data.byHour.map(h => ({ ...h, label: `${h.hour}:00` }))} label={r => r.label} series={[{ key: 'leads', label: enquiries, color: chartColor(1) }]} height={110} />
        </Section>
      </WidgetArea>

      <Section
        title={t('showcase.analytics.leads.inPeriod')}
        action={
          <span className="flex flex-wrap gap-2">
            <a href={csvHref} className={`${btnGhost} max-w-full`} download>
              <Download className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.analytics.leads.exportCsv')}</Truncate>
            </a>
            <Link href={inboxHref} className={`${btnGhost} max-w-full`}>
              <Inbox className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.analytics.leads.openInbox')}</Truncate>
            </Link>
          </span>
        }
      >
        <Table rows={data.rows} cols={cols} rowKey={r => r.id} empty={noneInPeriod} noun={t('showcase.analytics.leads.noun')} />
        {data.truncated && (
          <div className="mt-2">
            <Note>{t('showcase.analytics.leads.truncated', { count: count(data.rows.length) })}</Note>
          </div>
        )}
      </Section>

      <Note>{t('showcase.analytics.leads.note')}</Note>
    </div>
  )
}
