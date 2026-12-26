'use client'

import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { messagingInsights } from './messaging-insights'
import Link from 'next/link'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Banner, Kpi, Section, pct } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta, type Bucket } from '@/lib/overview/period'
import type { MessagingState, MessagingTotals } from '@/lib/overviews/marketing-messaging'
import { ap } from '@/lib/shared/admin-path'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ListFilters, useFilterQuery, SplitRow } from '@/components/admin/kit'
import { MESSAGING_FIELDS, MESSAGING_SEARCH } from '@/lib/filters/fields/messaging'
import { MessagingOverviewLoading } from './MessagingLoading'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

interface Data {
  bucket: Bucket
  current: MessagingTotals
  previous_totals: MessagingTotals
  channels: { channel: string; sent: number; delivered: number; failed: number; spend: number; total: number }[]
  failures: { key: string; label: string; count: number; channels: string[] }[]
  series: { label: string; email: number; whatsapp: number; sms: number; push: number; failed: number }[]
  broadcasts: {
    id: string
    title: string
    template: string
    sent_at: string | null
    recipients: number
    messages: number
    failed: number
    wa_cap: number
  }[]
  templates: { kind: string; channel: string; count: number; failed: number; spend: number }[]
  state: MessagingState
  attention: AttentionItem[]
}

type T = ReturnType<typeof useTranslations>

// Abroad a store has email and app push; WhatsApp and SMS, with their prices and Meta's cap, are India's.
const INDIA_CHANNELS = new Set(['whatsapp', 'sms'])

const seriesDefs = (t: T): SeriesDef[] => [
  { key: 'email', label: t('messaging.channels.email'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
  { key: 'whatsapp', label: t('messaging.channels.whatsapp'), color: 'rgb(34 197 94)', kind: 'bar', axis: 'count', on: true },
  { key: 'sms', label: t('messaging.channels.sms'), color: 'rgb(168 85 247)', kind: 'bar', axis: 'count', on: false },
  { key: 'push', label: t('messaging.channels.push'), color: 'rgb(249 115 22)', kind: 'bar', axis: 'count', on: false },
  { key: 'failed', label: t('messaging.columns.failed'), color: 'rgb(239 68 68)', kind: 'line', axis: 'count', on: true },
]
// i18n-keys: admin.marketing.messaging.channels.*
const channelName = (t: T, ch: string) => (t.has(`messaging.channels.${ch}`) ? t(`messaging.channels.${ch}`) : ch)
const human = (s: string) => s.replace(/_/g, ' ')

export default function MessagingOverview() {
  const t = useTranslations('admin.marketing')
  const { money, count, when } = useStoreKpiFormats()
  const india = useStoreIsIndia()
  const [period, setPeriod] = usePeriod()
  // KPIs and charts follow the broadcast list's filters (then only broadcasts count); the
  // PeriodBar owns from / to.
  const filters = useFilterQuery(MESSAGING_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/marketing/messaging/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const c = data?.current
  const p = data?.previous_totals

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={messagingInsights(t, india)} />} />
      <ListFilters entity="messaging" fields={MESSAGING_FIELDS} search={{ ...MESSAGING_SEARCH, placeholder: t('messaging.searchPlaceholder') }} period noun={t('messaging.noun')} tab="overview" exportable />
      {filters && <p className="text-xs text-foreground-muted">{t('messaging.overview.filtered')}</p>}
      {error && <Banner ok={false}>{error}</Banner>}
      {loading || !data || !c || !p ? (
        !error && <MessagingOverviewLoading />
      ) : (
        <>
          <WidgetArea area="marketing.messaging.overview.kpis">
            <Kpi
              label={t('messaging.columns.messages')}
              value={count(c.messages)}
              delta={delta(c.messages, p.messages)}
              sub={t('messaging.overview.broadcasts', { shown: count(c.broadcasts) })}
            />
            <Kpi label={t('messaging.channels.email')} value={count(c.emails)} delta={delta(c.emails, p.emails)} />
            {india && (
              <Kpi
                label={t('messaging.channels.whatsapp')}
                value={count(c.whatsapp)}
                delta={delta(c.whatsapp, p.whatsapp)}
                sub={t('messaging.overview.smsCount', { shown: count(c.sms) })}
              />
            )}
            <Kpi
              label={t('messaging.columns.failed')}
              value={count(c.failed)}
              delta={delta(c.failed, p.failed)}
              invert
              sub={t('messaging.overview.ofMessages', { rate: pct(c.failure_rate) })}
            />
            {india && (
              <Kpi
                label={t('messaging.overview.marketingCap')}
                value={count(c.wa_cap)}
                delta={delta(c.wa_cap, p.wa_cap)}
                invert
                sub={t('messaging.overview.heldByMeta')}
              />
            )}
            {india && (
              <Kpi
                label={t('messaging.columns.spend')}
                value={money(c.spend, 2)}
                delta={delta(c.spend, p.spend)}
                invert
                sub={c.priced ? t('messaging.overview.pricedSends', { shown: count(c.priced) }) : t('messaging.overview.noPrices')}
                highlight
              />
            )}
          </WidgetArea>

          <WidgetArea area="marketing.messaging.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>

          <WidgetArea area="marketing.messaging.overview.charts" kind="blocks" cols={1}>
          <SplitRow
            scroll="narrow"
            wide={
              <Section title={t('messaging.overview.byChannel')}>
                <TrendChart
                  points={data.series}
                  series={seriesDefs(t).filter(s => india || !INDIA_CHANNELS.has(s.key))}
                  bucket={data.bucket}
                  height={220}
                  ariaLabel={t('messaging.overview.byChannelAria')}
                />
              </Section>
            }
            narrow={
              <Section title={t('messaging.overview.failureReasons')}>
                {data.failures.length ? (
                  <ul className="space-y-2 text-sm">
                    {data.failures.map(f => (
                      <li key={f.key} className="flex justify-between gap-3 [overflow-wrap:anywhere]">
                        <span
                          className={
                            f.key === '63049' ? 'text-amber-700 dark:text-amber-400 font-medium' : 'text-foreground'
                          }
                        >
                          {f.label}
                          <span className="block text-xs text-foreground-muted">
                            {f.channels.map(ch => channelName(t, ch)).join(', ')}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums text-foreground-muted">{count(f.count)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-foreground-muted">{t('messaging.overview.noFailures')}</p>
                )}
              </Section>
            }
          />
          </WidgetArea>

          <WidgetArea area="marketing.messaging.overview.channels" kind="blocks" cols={1}>
          <Section title={t('messaging.overview.byChannelStatus')}>
            <Table
              rows={data.channels.filter(r => india || !INDIA_CHANNELS.has(r.channel))}
              rowKey={r => r.channel}
              empty={t('messaging.overview.noMessages')}
              cols={[
                { key: 'ch', label: t('messaging.columns.channel'), render: r => channelName(t, r.channel) },
                { key: 'total', label: t('messaging.columns.total'), num: true, render: r => count(r.total), sort: r => r.total },
                { key: 'sent', label: t('messaging.columns.sent'), num: true, render: r => count(r.sent), sort: r => r.sent },
                {
                  key: 'deliv',
                  label: t('messaging.columns.delivered'),
                  num: true,
                  render: r => count(r.delivered),
                  sort: r => r.delivered,
                },
                { key: 'failed', label: t('messaging.columns.failed'), num: true, render: r => count(r.failed), sort: r => r.failed },
                ...(india ? [{ key: 'spend', label: t('messaging.columns.spend'), num: true, render: (r: Data['channels'][number]) => money(r.spend, 2), sort: (r: Data['channels'][number]) => r.spend }] : []),
              ]}
            />
          </Section>
          </WidgetArea>

          <WidgetArea area="marketing.messaging.overview.lists" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Section
              title={t('messaging.overview.broadcastsSent')}
              action={
                <Link
                  href={ap('/admin/marketing/messaging?tab=list')}
                  className="text-xs text-accent-500 hover:underline"
                >
                  {t('messaging.overview.allMessages')}
                </Link>
              }
            >
              <Table
                rows={data.broadcasts}
                rowKey={r => r.id}
                empty={t('messaging.overview.noBroadcasts')}
                cols={[
                  {
                    key: 'title',
                    wrap: true,
                    label: t('messaging.columns.title'),
                    render: r => (
                      <Link
                        href={ap(`/admin/marketing/messaging/${r.id}/view`)}
                        title={r.title}
                        className="block text-accent-500 hover:underline max-md:relative max-md:hit-44"
                      >
                        <span className="line-clamp-1">{r.title}</span>
                      </Link>
                    ),
                  },
                  { key: 'tpl', label: t('messaging.columns.template'), render: r => <span className="text-xs">{human(r.template)}</span> },
                  { key: 'sent', label: t('messaging.columns.sent'), render: r => when(r.sent_at) },
                  { key: 'msgs', label: t('messaging.columns.messages'), num: true, render: r => count(r.messages), sort: r => r.messages },
                  {
                    key: 'failed',
                    label: t('messaging.columns.failed'),
                    num: true,
                    render: r =>
                      r.failed ? (
                        <span className="text-red-500">
                          {count(r.failed)}
                          {r.wa_cap ? ` ${t('messaging.overview.capped', { count: r.wa_cap })}` : ''}
                        </span>
                      ) : (
                        '-'
                      ),
                    sort: r => r.failed,
                  },
                ]}
              />
            </Section>
            {india && <Section title={t('messaging.overview.templatesUsed')}>
              <Table
                rows={data.templates}
                rowKey={r => `${r.kind}:${r.channel}`}
                empty={t('messaging.overview.noTemplates')}
                cols={[
                  { key: 'kind', label: t('messaging.columns.template'), render: r => human(r.kind) },
                  { key: 'ch', label: t('messaging.columns.channel'), render: r => channelName(t, r.channel) },
                  { key: 'n', label: t('messaging.columns.sent'), num: true, render: r => count(r.count), sort: r => r.count },
                  { key: 'failed', label: t('messaging.columns.failed'), num: true, render: r => count(r.failed), sort: r => r.failed },
                  { key: 'spend', label: t('messaging.columns.spend'), num: true, render: r => money(r.spend, 2), sort: r => r.spend },
                ]}
              />
            </Section>}
          </WidgetArea>
          {(data.state.scheduled > 0 || data.state.drafts > 0) && (
            <p className="text-xs text-foreground-muted">
              {data.state.next_scheduled
                ? t('messaging.overview.scheduledNext', { shown: count(data.state.scheduled), when: when(String(data.state.next_scheduled)) })
                : t('messaging.overview.scheduled', { shown: count(data.state.scheduled) })}{' '}
              · {t('messaging.overview.drafts', { shown: count(data.state.drafts) })}
            </p>
          )}
        </>
      )}
    </div>
  )
}
