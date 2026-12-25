'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { campaignsInsights } from './campaigns-insights'
import Link from 'next/link'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Badge, Banner, Kpi, Section, Table, pct } from '@/components/admin/channels/ui'
import { TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta, type Bucket } from '@/lib/overview/period'
import type { CampaignRowStats, CampaignStats, CampaignTotals } from '@/lib/overviews/campaigns'
import { ap } from '@/lib/shared/admin-path'
import CampaignsOverviewLoading from './CampaignsOverviewLoading'
import { SplitRow } from '@/components/admin/kit'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

interface Data {
  bucket: Bucket
  current: CampaignTotals
  previous_totals: CampaignTotals
  enabled: number
  total_campaigns: number
  series: { label: string; sends: number; opened: number; clicked: number; converted: number }[]
  campaigns: (CampaignRowStats & { failed: number })[]
  channels: (CampaignStats & { channel: string })[]
  failures: { key: string; label: string; count: number; channels: string[] }[]
  idle: { kind: string; name: string; last_run_at: string | null }[]
  attention: AttentionItem[]
}

// i18n-keys: admin.customers.campaigns.overview.series.*
const SERIES: Omit<SeriesDef, 'label'>[] = [
  { key: 'sends', color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
  { key: 'opened', color: 'rgb(34 197 94)', kind: 'line', axis: 'count', on: true },
  { key: 'clicked', color: 'rgb(224 123 63)', kind: 'line', axis: 'count', on: false },
  { key: 'converted', color: 'rgb(168 85 247)', kind: 'line', axis: 'count', on: false },
]
// Brand names; email and push are translated.
const CHANNEL: Record<string, string> = { whatsapp: 'WhatsApp', sms: 'SMS' }

export default function CampaignsOverview() {
  const t = useTranslations('admin.customers')
  const { money, count, when } = useStoreKpiFormats()
  const insights = useMemo(() => campaignsInsights(t), [t])
  const series = useMemo<SeriesDef[]>(() => SERIES.map(s => ({ ...s, label: t(`campaigns.overview.series.${s.key}`) })), [t])
  const channelName = (ch: string) =>
    ch === 'email' ? t('campaigns.channel.email') : ch === 'push' ? t('campaigns.channel.push') : (CHANNEL[ch] ?? ch)
  const [period, setPeriod] = usePeriod()
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/campaigns/overview?from=${period.from}&to=${period.to}`
  )
  const c = data?.current
  const p = data?.previous_totals

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading || !data || !c || !p ? (
        !error && <CampaignsOverviewLoading />
      ) : (
        <>
          <WidgetArea area="campaigns.overview.kpis">
            <Kpi
              label={t('campaigns.overview.kpi.sends')}
              value={count(c.sends)}
              delta={delta(c.sends, p.sends)}
              sub={t('campaigns.overview.kpi.campaignsOn', { enabled: count(data.enabled), total: count(data.total_campaigns) })}
            />
            <Kpi
              label={t('campaigns.overview.kpi.openRate')}
              value={pct(c.open_rate)}
              delta={delta(c.open_rate, p.open_rate)}
              sub={t('campaigns.overview.kpi.opensEmail', { count: c.opened, n: count(c.opened) })}
            />
            <Kpi
              label={t('campaigns.overview.kpi.clickRate')}
              value={pct(c.click_rate)}
              delta={delta(c.click_rate, p.click_rate)}
              sub={t('campaigns.overview.kpi.clicks', { count: c.clicked, n: count(c.clicked) })}
            />
            <Kpi
              label={t('campaigns.overview.kpi.conversions')}
              value={count(c.converted)}
              delta={delta(c.converted, p.converted)}
              sub={t('campaigns.overview.kpi.ofSends', { rate: pct(c.conversion_rate) })}
            />
            <Kpi
              label={t('campaigns.stats.revenue')}
              value={money(c.revenue)}
              delta={delta(c.revenue, p.revenue)}
              sub={t('campaigns.overview.kpi.utmTagged', { amount: money(c.utm_revenue) })}
              highlight
            />
            <Kpi
              label={t('campaigns.overview.kpi.unsubscribes')}
              value={count(c.unsubscribed)}
              delta={delta(c.unsubscribed, p.unsubscribed)}
              invert
              sub={t('campaigns.overview.kpi.bounced', { count: c.bounced, n: count(c.bounced) })}
            />
          </WidgetArea>

          <WidgetArea area="campaigns.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>

          <WidgetArea area="campaigns.overview.charts" kind="blocks" cols={1}>
          <SplitRow
            scroll="narrow"
            wide={
              <Section title={t('campaigns.overview.engagementTitle')}>
                <TrendChart
                  points={data.series}
                  series={series}
                  bucket={data.bucket}
                  height={220}
                  ariaLabel={t('campaigns.overview.chartLabel')}
                />
              </Section>
            }
            narrow={
              <Section title={t('campaigns.overview.byChannel')}>
                <Table
                  rows={data.channels}
                  rowKey={r => r.channel}
                  empty={t('campaigns.overview.noSends')}
                  cols={[
                    { key: 'ch', label: t('campaigns.overview.cols.channel'), render: r => channelName(r.channel) },
                    { key: 'sends', label: t('campaigns.overview.cols.sends'), num: true, render: r => count(r.sends) },
                    { key: 'conv', label: t('campaigns.overview.cols.conv'), num: true, hideUnder: 'sm', render: r => count(r.converted) },
                    { key: 'rev', label: t('campaigns.stats.revenue'), num: true, render: r => money(r.revenue) },
                  ]}
                />
                {data.failures.length > 0 && (
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">
                      {t('campaigns.overview.failedWaSms')}
                    </h3>
                    <ul className="space-y-1 text-sm">
                      {data.failures.map(f => (
                        <li key={f.key} className="flex justify-between gap-3">
                          <span className={f.key === '63049' ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}>
                            {f.label}
                          </span>
                          <span className="tabular-nums text-foreground-muted">{count(f.count)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Section>
            }
          />
          </WidgetArea>

          <WidgetArea area="campaigns.overview.lists" kind="blocks" cols={1} className="space-y-4" outside>
          <Section
            title={t('campaigns.overview.byCampaign')}
            action={
              <div className="flex items-center gap-3">
                <Link href={ap('/admin/campaigns?tab=list')} className="text-xs text-accent-500 hover:underline">
                  {t('campaigns.overview.allCampaigns')}
                </Link>
                <ExportButton exportKey="campaigns.performance" range={{ from: period.from, to: period.to }} />
              </div>
            }
          >
            <Table
              rows={data.campaigns}
              rowKey={r => r.kind}
              empty={t('campaigns.overview.noCampaignSends')}
              cols={[
                {
                  key: 'name',
                  label: t('campaigns.overview.cols.campaign'),
                  wrap: true,
                  render: r => (
                    <span className="inline-flex items-center gap-2">
                      <Link href={ap(`/admin/campaigns/${r.kind}`)} className="text-accent-500 hover:underline">
                        {r.name}
                      </Link>
                      {r.enabled === false && <Badge>{t('campaigns.off')}</Badge>}
                    </span>
                  ),
                },
                { key: 'sends', label: t('campaigns.overview.cols.sends'), num: true, render: r => count(r.sends), sort: r => r.sends },
                {
                  key: 'push',
                  label: t('campaigns.overview.cols.push'),
                  hideUnder: 'lg',
                  num: true,
                  render: r => {
                    if (!r.pushes) return '-'
                    if (!r.push_opened) return count(r.pushes)
                    return t('campaigns.overview.pushOpened', { pushes: count(r.pushes), count: r.push_opened, n: count(r.push_opened) })
                  },
                  sort: r => r.pushes,
                },
                { key: 'open', label: t('campaigns.overview.cols.open'), num: true, render: r => pct(r.open_rate), sort: r => r.open_rate ?? -1 },
                {
                  key: 'click',
                  label: t('campaigns.overview.cols.click'),
                  num: true,
                  render: r => pct(r.click_rate),
                  sort: r => r.click_rate ?? -1,
                },
                { key: 'conv', label: t('campaigns.overview.cols.conv'), num: true, render: r => count(r.converted), sort: r => r.converted },
                { key: 'rev', label: t('campaigns.stats.revenue'), num: true, render: r => money(r.revenue), sort: r => r.revenue },
                {
                  key: 'unsub',
                  label: t('campaigns.overview.cols.unsub'),
                  hideUnder: 'lg',
                  num: true,
                  render: r => count(r.unsubscribed),
                  sort: r => r.unsubscribed,
                },
                {
                  key: 'failed',
                  label: t('campaigns.stats.failed'),
                  num: true,
                  render: r => (r.failed ? <span className="text-red-500">{count(r.failed)}</span> : '-'),
                  sort: r => r.failed,
                },
              ]}
            />
          </Section>

          {data.idle.length > 0 && (
            <Section title={t('campaigns.overview.idleTitle')}>
              <Table
                rows={data.idle}
                rowKey={r => r.kind}
                cols={[
                  {
                    key: 'name',
                    wrap: true,
                    label: t('campaigns.overview.cols.campaign'),
                    render: r => (
                      <Link href={ap(`/admin/campaigns/${r.kind}`)} className="text-accent-500 hover:underline">
                        {r.name}
                      </Link>
                    ),
                  },
                  { key: 'run', label: t('campaigns.overview.cols.lastRun'), render: r => (r.last_run_at ? when(r.last_run_at) : t('campaigns.overview.neverRun')) },
                ]}
              />
            </Section>
          )}
          </WidgetArea>
        </>
      )}
    </div>
  )
}
