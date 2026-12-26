'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Banner, Kpi, Section, pct, type Col } from '@/components/admin/channels/ui'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useOverviewData } from '@/components/admin/overview/kit'
import { MessagingTabSkeleton } from './FinanceSkeletons'
import { ap } from '@/lib/shared/admin-path'
import { delta } from '@/lib/overview/period'
import { KeyedTrendCard, MixDonutCard } from '@/components/admin/kit/charts'
import { FinancePeriodBar, useFinancePeriod, type FinanceOverviewContract } from './finance'
import { SplitRow } from '@/components/admin/kit'
import type { T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { messageKindText } from '@/lib/shared/messaging/kind-labels'

// Jeffi's charges, in rupees for every store.
const money = (v: number | null | undefined, digits = 0) => (v == null || !Number.isFinite(v) ? '-' : formatPlatformMoney(v, { fractionDigits: digits }))

// Finance → Messaging. Spend across SMS / WhatsApp / email with the trend + mix split, plus four
// breakdowns (channel, direction, template, campaign) and a top-recipient list. Rows deep-link to
// existing routes — no modals; writes stay in /admin/marketing.

type ChannelKey = 'sms' | 'whatsapp' | 'email'
type DirectionKey = 'txn' | 'promo' | 'marketing'

interface Totals {
  total: number
  sms: number
  whatsapp: number
  email: number
  sends: number
  failed: number
}
interface ByChannel { key: ChannelKey; sends: number; failed: number; spent: number }
interface ByDirection { key: DirectionKey; sends: number; spent: number }
interface ByTemplate { slug: string; channel: ChannelKey; sends: number; spent: number }
interface ByCampaign { id: string; name: string; channel: ChannelKey; sends: number; spent: number }
interface TopRecipient { to: string; channel: ChannelKey; sends: number; spent: number }

interface Payload extends FinanceOverviewContract<Totals> {
  by_channel: ByChannel[]
  by_direction: ByDirection[]
  by_template: ByTemplate[]
  by_campaign: ByCampaign[]
  top_recipients: TopRecipient[]
}

const CHANNEL_KEYS: readonly ChannelKey[] = ['sms', 'whatsapp', 'email']
const channelLabels = (t: T): Record<ChannelKey, string> => ({ sms: 'SMS', whatsapp: 'WhatsApp', email: t('financial.kpi.email') })
const CHANNEL_COLOR: Record<ChannelKey, string> = {
  sms: 'rgb(59 130 246)',
  whatsapp: 'rgb(16 185 129)',
  email: 'rgb(234 179 8)',
}

const directionLabels = (t: T): Record<DirectionKey, string> => ({
  txn: t('financial.messaging.direction.txn'),
  promo: t('financial.messaging.direction.promo'),
  marketing: t('financial.messaging.direction.marketing'),
})
const directionHints = (t: T): Record<DirectionKey, string> => ({
  txn: t('financial.messaging.hint.txn'),
  promo: t('financial.messaging.hint.promo'),
  marketing: t('financial.messaging.hint.marketing'),
})

function ChannelPill({ k }: { k: ChannelKey }) {
  const t = useTranslations('admin.commerce')
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-foreground-muted">
      <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: CHANNEL_COLOR[k] }} aria-hidden />
      {channelLabels(t)[k]}
    </span>
  )
}

export function MessagingTab() {
  const { range } = useFinancePeriod('30d')
  const { data, error, loading, reload } = useOverviewData<Payload>(
    `/api/admin/financial/messaging-spend?from=${range.from}&to=${range.to}`
  )
  return (
    <div className="space-y-5 max-md:space-y-4">
      <FinancePeriodBar onRefresh={reload} busy={loading} actions={<ExportButton exportKey="financial.messaging-spend" range={range} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <MessagingTabSkeleton /> : data && <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: Payload }) {
  const t = useTranslations('admin.commerce')
  const core = useTranslations('admin.core')
  const { count } = useStoreKpiFormats()
  const channels = channelLabels(t)
  const directions = directionLabels(t)
  const hints = directionHints(t)
  const c = d.current
  const p = d.previous
  const failRate = c.sends ? c.failed / c.sends : null

  const dirCols: Col<ByDirection>[] = [
    {
      key: 'direction',
      wrap: true,
      label: t('financial.col.direction'),
      render: r => (
        <div>
          <div className="text-foreground">{directions[r.key]}</div>
          <div className="text-xs text-foreground-muted">{hints[r.key]}</div>
        </div>
      ),
    },
    { key: 'sends', label: t('financial.col.sends'), num: true, render: r => count(r.sends), sort: r => r.sends },
    { key: 'spent', label: t('financial.col.spent'), num: true, render: r => money(r.spent, 2), sort: r => r.spent },
  ]

  const tplCols: Col<ByTemplate>[] = [
    {
      key: 'slug',
      wrap: true,
      label: t('financial.col.template'),
      render: r => <span className="text-foreground">{messageKindText(core, r.slug)}</span>,
      sort: r => messageKindText(core, r.slug),
    },
    { key: 'channel', label: t('financial.col.channel'), render: r => <ChannelPill k={r.channel} />, sort: r => r.channel },
    { key: 'sends', label: t('financial.col.sends'), num: true, render: r => count(r.sends), sort: r => r.sends },
    { key: 'spent', label: t('financial.col.spent'), num: true, render: r => money(r.spent, 2), sort: r => r.spent },
  ]

  const campCols: Col<ByCampaign>[] = [
    {
      key: 'name',
      wrap: true,
      label: t('financial.col.campaign'),
      render: r => (
        <Link href={ap(`/admin/marketing/messaging/${r.id}`)} className="text-accent-500 hover:underline">
          {r.name}
        </Link>
      ),
      sort: r => r.name,
    },
    { key: 'channel', label: t('financial.col.channel'), render: r => <ChannelPill k={r.channel} />, sort: r => r.channel },
    { key: 'sends', label: t('financial.col.sends'), num: true, render: r => count(r.sends), sort: r => r.sends },
    { key: 'spent', label: t('financial.col.spent'), num: true, render: r => money(r.spent, 2), sort: r => r.spent },
  ]

  const rcpCols: Col<TopRecipient>[] = [
    {
      key: 'to',
      label: t('financial.col.recipient'),
      render: r => (
        <Link
          href={ap(`/admin/customers?search=${encodeURIComponent(r.to)}`)}
          className="text-accent-500 hover:underline font-mono text-xs"
        >
          {r.to}
        </Link>
      ),
      sort: r => r.to,
    },
    { key: 'channel', label: t('financial.col.channel'), render: r => <ChannelPill k={r.channel} />, sort: r => r.channel },
    { key: 'sends', label: t('financial.col.sends'), num: true, render: r => count(r.sends), sort: r => r.sends },
    { key: 'spent', label: t('financial.col.spent'), num: true, render: r => money(r.spent, 2), sort: r => r.spent },
  ]

  const totalFromChannels = d.by_channel.reduce((s, r) => s + r.spent, 0)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.messaging.kpis">
        <Kpi
          label={t('financial.kpi.totalSpend')}
          value={money(c.total, 2)}
          delta={delta(c.total, p.total)}
          invert
          highlight
        />
        <Kpi label="SMS" value={money(c.sms, 2)} delta={delta(c.sms, p.sms)} invert sub={subFor(t, d.by_channel, 'sms', count)} />
        <Kpi label="WhatsApp" value={money(c.whatsapp, 2)} delta={delta(c.whatsapp, p.whatsapp)} invert sub={subFor(t, d.by_channel, 'whatsapp', count)} />
        <Kpi label={t('financial.kpi.email')} value={money(c.email, 2)} delta={delta(c.email, p.email)} invert sub={subFor(t, d.by_channel, 'email', count)} />
        <Kpi label={t('financial.kpi.sends')} value={count(c.sends)} delta={delta(c.sends, p.sends)} />
        <Kpi
          label={t('financial.kpi.failed')}
          value={count(c.failed)}
          sub={failRate != null ? t('financial.messaging.bounced', { rate: pct(failRate, 1) }) : t('financial.messaging.noBounces')}
        />
      </WidgetArea>

      <WidgetArea area="financial.messaging.charts" kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          // i18n-keys: admin.commerce.financial.chart.granHint.*
          <KeyedTrendCard
            title={t('financial.section.spendByChannel')}
            hint={t(`financial.chart.granHint.${d.bucket}`)}
            data={d.series ?? []}
            keys={[...CHANNEL_KEYS]}
            labels={channels}
            granularity={d.bucket}
            unit="charge"
          />
        }
        narrow={
          <MixDonutCard
            title={t('financial.section.byChannel')}
            segments={d.by_channel
              .filter(r => r.spent > 0)
              .map(r => ({ label: channels[r.key], value: r.spent, color: CHANNEL_COLOR[r.key] }))}
            total={money(totalFromChannels)}
            totalLabel={t('financial.col.spent')}
          />
        }
      />
      </WidgetArea>

      <Section title={t('financial.section.byDirection')}>
        <Table rows={d.by_direction} cols={dirCols} rowKey={r => r.key} empty={t('financial.messaging.noSends')} />
      </Section>

      <Section title={t('financial.section.byTemplate')}>
        <Table
          rows={d.by_template}
          cols={tplCols}
          rowKey={r => `${r.channel}|${r.slug}`}
          empty={t('financial.messaging.noTemplateSends')}
        />
      </Section>

      <Section title={t('financial.section.byCampaign')}>
        <Table
          rows={d.by_campaign}
          cols={campCols}
          rowKey={r => `${r.channel}|${r.id}`}
          empty={t('financial.messaging.noCampaignSends')}
        />
      </Section>

      <Section title={t('financial.section.topRecipients')}>
        <Table
          rows={d.top_recipients}
          cols={rcpCols}
          rowKey={r => `${r.channel}|${r.to}`}
          empty={t('financial.messaging.noRecipients')}
        />
      </Section>
    </div>
  )
}

function subFor(t: T, by: ByChannel[], k: ChannelKey, count: (n: number) => string): string | undefined {
  const r = by.find(x => x.key === k)
  if (!r || !r.sends) return undefined
  const parts = [t('financial.counts.sends', { count: count(r.sends) })]
  if (r.failed) parts.push(t('financial.counts.failed', { count: count(r.failed) }))
  return parts.join(' · ')
}
