'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { programsInsights } from './programs-insights'
import Link from 'next/link'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Badge, Banner, Kpi, Section, pct } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta, type Bucket } from '@/lib/overview/period'
import type { LoyaltyTotals, ReferralTotals } from '@/lib/overviews/customer-programs'
import { TIER_KEYS, tierRank } from '@/lib/loyalty/tiers'
import { ap } from '@/lib/shared/admin-path'
import { ProgramsOverviewLoading } from './ProgramsLoading'
import { SplitRow } from '@/components/admin/kit'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

interface Person {
  id: string
  name: string
  email: string
}
interface Data {
  bucket: Bucket
  loyalty: {
    enabled: boolean
    current: LoyaltyTotals
    previous: LoyaltyTotals
    members: number
    by_tier: Record<string, number>
    outstanding_points: number
    liability: number
    redeemable_members: number
    series: { label: string; issued: number; redeemed: number }[]
    top_earners: (Person & { earned: number; redeemed: number; points: number; tier: string })[]
  }
  referrals: {
    enabled: boolean
    current: ReferralTotals
    previous: ReferralTotals
    all_time: { signups: number; referrers: number; pointsPaid: number }
    top_referrers: (Person & { signups: number; rewarded: number; revenue: number })[]
  }
  attention: AttentionItem[]
}

const SERIES: Omit<SeriesDef, 'label'>[] = [
  { key: 'issued', color: 'rgb(34 197 94)', kind: 'bar', axis: 'count', on: true },
  { key: 'redeemed', color: 'rgb(224 123 63)', kind: 'bar', axis: 'count', on: true },
]
const TIER_COLORS: Record<string, string> = {
  bronze: 'rgb(180 83 9)',
  silver: 'rgb(148 163 184)',
  gold: 'rgb(234 179 8)',
  platinum: 'rgb(99 102 241)',
}

const customer = (p: Person) => (
  <Link href={ap(`/admin/customers/${p.id}/view`)} title={p.name} className="block max-w-[220px] truncate text-accent-500 hover:underline">
    {p.name}
  </Link>
)

export default function ProgramsOverview() {
  const t = useTranslations('admin.customers')
  const insights = useMemo(() => programsInsights(t), [t])
  const [period, setPeriod] = usePeriod()
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/customer-programs/overview?from=${period.from}&to=${period.to}`
  )

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading || !data ? !error && <ProgramsOverviewLoading /> : <Body data={data} />}
    </div>
  )
}

function Body({ data }: { data: Data }) {
  const t = useTranslations('admin.customers')
  const { money, count } = useStoreKpiFormats()
  // i18n-keys: admin.customers.programs.tiers.*
  const tierLabel = (key: string) => t(`programs.tiers.${TIER_KEYS[tierRank(key)]}`)
  const series: SeriesDef[] = SERIES.map(s => ({
    ...s,
    label: s.key === 'issued' ? t('programs.overview.pointsIssued') : t('programs.pointsRedeemed'),
  }))
  const l = data.loyalty
  const lc = l.current
  const lp = l.previous
  const r = data.referrals
  const rc = r.current
  const rp = r.previous
  return (
    <>
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('programs.tabs.loyalty')}</h2>
        <Badge tone={l.enabled ? 'green' : 'muted'}>{l.enabled ? t('programs.on') : t('programs.off')}</Badge>
      </div>
      <WidgetArea area="customer_programs.overview.kpis">
        <Kpi
          label={t('programs.overview.pointsIssued')}
          value={count(lc.issued)}
          delta={delta(lc.issued, lp.issued)}
          sub={t('programs.overview.orders', { count: lc.earning_orders, n: count(lc.earning_orders) })}
        />
        <Kpi
          label={t('programs.pointsRedeemed')}
          value={count(lc.redeemed)}
          delta={delta(lc.redeemed, lp.redeemed)}
          sub={t('programs.overview.ofIssued', { rate: pct(lc.redeem_rate) })}
        />
        <Kpi label={t('programs.overview.pointsReversed')} value={count(lc.reversed)} delta={delta(lc.reversed, lp.reversed)} invert />
        <Kpi
          label={t('programs.overview.liability')}
          value={money(l.liability)}
          sub={t('programs.overview.pointsHeld', { count: l.outstanding_points, n: count(l.outstanding_points) })}
          highlight
        />
        <Kpi
          label={t('programs.overview.activeMembers')}
          value={count(lc.active_members)}
          delta={delta(lc.active_members, lp.active_members)}
          sub={t('programs.overview.membersTotal', { count: l.members, n: count(l.members) })}
        />
        <Kpi
          label={t('programs.overview.newMembers')}
          value={count(lc.new_members)}
          delta={delta(lc.new_members, lp.new_members)}
          sub={t('programs.overview.canRedeem', { count: l.redeemable_members, n: count(l.redeemable_members) })}
        />
      </WidgetArea>

      <WidgetArea area="customer_programs.overview.attention" kind="blocks" cols={1}>
      <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
      </WidgetArea>

      <WidgetArea area="customer_programs.overview.charts" kind="blocks" cols={1}>
      <SplitRow
        wide={
          <Section title={t('programs.overview.chartTitle')}>
            <TrendChart
              points={l.series}
              series={series}
              bucket={data.bucket}
              height={220}
              ariaLabel={t('programs.overview.chartAria')}
            />
          </Section>
        }
        narrow={
          <Section title={t('programs.overview.byTier')}>
            <DonutSplit
              segments={TIER_KEYS.map(k => ({ label: tierLabel(k), value: l.by_tier[k] ?? 0, color: TIER_COLORS[k] }))}
              centerLabel={t('programs.overview.membersCenter')}
              centerValue={count(l.members)}
            />
          </Section>
        }
      />
      </WidgetArea>

      <WidgetArea area="customer_programs.overview.top_earners" kind="blocks" cols={1}>
      <Section
        title={t('programs.overview.topEarners')}
        action={
          <div className="flex items-center gap-3">
            <Link href={ap('/admin/customer-programs?tab=loyalty')} className="text-xs text-accent-500 hover:underline">
              {t('programs.overview.allMembers')}
            </Link>
            <ExportButton exportKey="loyalty.top-earners" />
          </div>
        }
      >
        <Table
          rows={l.top_earners}
          rowKey={x => x.id}
          empty={t('programs.overview.noEarners')}
          cols={[
            { key: 'name', label: t('programs.customer'), render: customer, sort: x => x.name.toLowerCase() },
            { key: 'tier', label: t('programs.tier'), render: x => <Badge>{tierLabel(x.tier)}</Badge>, sort: x => x.tier },
            { key: 'earned', label: t('programs.overview.earned'), num: true, render: x => count(x.earned), sort: x => x.earned },
            { key: 'redeemed', label: t('programs.overview.redeemed'), num: true, render: x => count(x.redeemed), sort: x => x.redeemed },
            { key: 'points', label: t('programs.overview.balance'), num: true, render: x => count(x.points), sort: x => x.points },
          ]}
        />
      </Section>
      </WidgetArea>

      <div className="flex items-center gap-2 pt-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('programs.tabs.referrals')}</h2>
        <Badge tone={r.enabled ? 'green' : 'muted'}>{r.enabled ? t('programs.on') : t('programs.off')}</Badge>
      </div>
      <WidgetArea area="customer_programs.overview.kpis_2">
        <Kpi label={t('programs.overview.invitesSent')} value={count(rc.invites)} delta={delta(rc.invites, rp.invites)} />
        <Kpi
          label={t('programs.signups')}
          value={count(rc.signups)}
          delta={delta(rc.signups, rp.signups)}
          sub={t('programs.overview.ofInvites', { rate: pct(rc.signup_rate) })}
        />
        <Kpi label={t('programs.overview.firstOrders')} value={count(rc.first_orders)} delta={delta(rc.first_orders, rp.first_orders)} />
        <Kpi
          label={t('programs.referredRevenue')}
          value={money(rc.revenue)}
          delta={delta(rc.revenue, rp.revenue)}
          sub={t('programs.overview.orders', { count: rc.orders, n: count(rc.orders) })}
          highlight
        />
        <Kpi
          label={t('programs.rewarded')}
          value={count(rc.rewarded)}
          delta={delta(rc.rewarded, rp.rewarded)}
          sub={t('programs.overview.pointsPaidCount', { count: rc.points_paid, n: count(rc.points_paid) })}
        />
        <Kpi
          label={t('programs.overview.allTimeSignups')}
          value={count(r.all_time.signups)}
          sub={t('programs.referrerCount', { count: r.all_time.referrers, n: count(r.all_time.referrers) })}
        />
      </WidgetArea>

      <WidgetArea area="customer_programs.overview.top_referrers" kind="blocks" cols={1}>
      <Section
        title={t('programs.overview.topReferrers')}
        action={
          <div className="flex items-center gap-3">
            <Link href={ap('/admin/customer-programs?tab=referrals')} className="text-xs text-accent-500 hover:underline">
              {t('programs.overview.allReferrals')}
            </Link>
            <ExportButton exportKey="referrals.top-referrers" />
          </div>
        }
      >
        <Table
          rows={r.top_referrers}
          rowKey={x => x.id}
          empty={t('programs.overview.noReferrers')}
          cols={[
            { key: 'name', label: t('programs.referrer'), render: customer, sort: x => x.name.toLowerCase() },
            { key: 'signups', label: t('programs.signups'), num: true, render: x => count(x.signups), sort: x => x.signups },
            { key: 'rewarded', label: t('programs.rewarded'), num: true, render: x => count(x.rewarded), sort: x => x.rewarded },
            {
              key: 'revenue',
              label: t('programs.referredRevenue'),
              num: true,
              render: x => money(x.revenue),
              sort: x => x.revenue,
            },
          ]}
        />
      </Section>
      </WidgetArea>
    </>
  )
}
