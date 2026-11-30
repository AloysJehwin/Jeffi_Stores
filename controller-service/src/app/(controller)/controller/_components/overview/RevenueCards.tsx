import { DashCard, DeltaChip, MetricList } from '@/components/admin/dashboard'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { rs, rsCompact } from '@/components/admin/kit/format'
import type { HomeRevenue, RevenueGroup } from '@controller/lib/overviews/controller-home'
import { GROUP_COLOR, GROUP_LABEL, SERIES_COLORS, asPct } from './palette'
import RevenueCompare from './RevenueCompare'
import { SectionLink } from './SectionLink'

const GROUPS: RevenueGroup[] = ['subscriptions', 'usage', 'commission']

/** Revenue billed in the period against the previous one, with the subscriptions / usage / commission split. */
export function RevenueTrendCard({ revenue, className = '' }: { revenue: HomeRevenue; className?: string }) {
  const { total, groups, series, bucket } = revenue
  return (
    <DashCard className={className} title="Platform revenue" hint="subscriptions, wallet usage and order commission billed" action={<SectionLink href="/billing" label="Billing" />}>
      <p className="text-[32px] font-semibold leading-10 tracking-tight tabular-nums text-foreground sm:text-[40px] sm:leading-[48px]">{rs(total.cur)}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-foreground-muted">
        <DeltaChip value={asPct(total.delta)} />
        <span>vs {rs(total.prev)} the previous period</span>
      </p>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs" aria-label="Revenue by group">
        {GROUPS.map(g => (
          <li key={g} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: GROUP_COLOR[g] }} />
            <span className="text-foreground-muted">{GROUP_LABEL[g]}</span>
            <span className="font-semibold tabular-nums text-foreground">{rs(groups[g].cur)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <RevenueCompare series={series} bucket={bucket} />
      </div>
    </DashCard>
  )
}

/** Each stream's share and its change. */
export function RevenueStreamsCard({ revenue }: { revenue: HomeRevenue }) {
  const live = revenue.streams.filter(s => s.cur > 0)
  return (
    <DashCard className="h-full" title="Revenue by stream" hint="this period" action={<SectionLink href="/pricing" label="Pricing" />}>
      {revenue.streams.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">Nothing billed in this period.</p>
      ) : (
        <>
          {live.length > 0 && (
            <DonutSplit size={120} centerValue={rsCompact(revenue.total.cur)} centerLabel="billed" segments={live.map((s, i) => ({ label: s.label, value: s.cur, color: SERIES_COLORS[i % SERIES_COLORS.length] }))} />
          )}
          <MetricList
            className="mt-3"
            metrics={revenue.streams.map(s => ({ label: s.label, hint: GROUP_LABEL[s.group], value: rs(s.cur), delta: asPct(s.delta) }))}
          />
        </>
      )}
    </DashCard>
  )
}

const WALLET_SERIES: SeriesDef[] = [
  { key: 'topups', label: 'Top-ups', color: GROUP_COLOR.subscriptions, kind: 'bar', axis: 'money', on: true },
  { key: 'spend', label: 'Spend', color: GROUP_COLOR.usage, kind: 'line', axis: 'money', on: true },
]

/** What stores loaded into their wallets against what they used. */
export function WalletFlowCard({ revenue }: { revenue: HomeRevenue }) {
  const w = revenue.wallet
  return (
    <DashCard className="h-full" title="Wallet top-ups vs spend" hint={`${w.topup_count} top-ups · ${rs(w.balance)} held now`} action={<SectionLink href="/billing" label="Billing" />}>
      <dl className="mb-3 grid grid-cols-2 gap-3">
        {(
          [
            ['Top-ups', w.topups],
            ['Spend', w.spend],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[11px] text-foreground-muted">{label}</dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              <span className="text-lg font-semibold tabular-nums text-foreground">{rs(v.cur)}</span>
              <DeltaChip value={asPct(v.delta)} />
            </dd>
          </div>
        ))}
      </dl>
      <TrendChart
        height={170}
        bucket={revenue.bucket}
        series={WALLET_SERIES}
        ariaLabel="Wallet top-ups and spend over time"
        points={w.series.map(p => ({ label: p.bucket, topups: p.topups, spend: p.spend }))}
      />
    </DashCard>
  )
}
