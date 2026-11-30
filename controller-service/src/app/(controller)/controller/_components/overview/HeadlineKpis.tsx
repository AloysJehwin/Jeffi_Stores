import Link from 'next/link'
import { DashCard, DeltaChip, Sparkline } from '@/components/admin/dashboard'
import { numStr, pctStr, rs } from '@/components/admin/kit/format'
import type { HomeRevenue, HomeStores, HomeUsage } from '@controller/lib/overviews/controller-home'
import { asPct } from './palette'

/** The admin dashboard's KPI card: value, change against the previous period and a sparkline. `delta` is a
 *  fraction; leave it undefined for a point-in-time figure, which shows `sub` instead. */
export function KpiCard({
  label,
  value,
  delta,
  invert,
  spark,
  sub,
  href,
}: {
  label: string
  value: string
  delta?: number | null
  invert?: boolean
  spark?: number[]
  sub?: string
  href?: string
}) {
  const body = (
    <div className="flex items-end justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground-muted">{label}</p>
        <p className="mt-1 text-[22px] font-semibold leading-8 tracking-tight tabular-nums text-foreground sm:text-[28px] [overflow-wrap:anywhere]">{value}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-foreground-muted">
          {delta !== undefined && <DeltaChip value={asPct(delta)} invert={invert} />}
          <span>{sub ?? 'vs previous period'}</span>
        </p>
      </div>
      {spark && spark.length > 1 && <Sparkline values={spark} width={96} height={32} ariaLabel={`${label} trend`} className="hidden shrink-0 sm:block" />}
    </div>
  )
  return href ? (
    <Link href={href} aria-label={label} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
      <DashCard className="h-full transition-transform duration-200 hover:-translate-y-0.5">{body}</DashCard>
    </Link>
  ) : (
    <DashCard className="h-full">{body}</DashCard>
  )
}

/** Two rows of four: money, then stores and usage. */
export function HeadlineKpis({ stores, revenue, usage }: { stores: HomeStores | null; revenue: HomeRevenue | null; usage: HomeUsage | null }) {
  const na = 'Unavailable right now'
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {revenue ? (
        <>
          <KpiCard label="Platform revenue" value={rs(revenue.total.cur)} delta={revenue.total.delta} spark={revenue.series.map(p => p.current)} href="/billing" />
          <KpiCard label="MRR" value={rs(revenue.mrr)} sub="recurring, as of today" href="/billing?tab=list" />
          <KpiCard label="Wallet top-ups" value={rs(revenue.wallet.topups.cur)} delta={revenue.wallet.topups.delta} spark={revenue.wallet.series.map(p => p.topups)} href="/billing" />
          <KpiCard label="Wallet spend" value={rs(revenue.wallet.spend.cur)} delta={revenue.wallet.spend.delta} spark={revenue.wallet.series.map(p => p.spend)} href="/billing" />
        </>
      ) : (
        ['Platform revenue', 'MRR', 'Wallet top-ups', 'Wallet spend'].map(l => <KpiCard key={l} label={l} value="–" sub={na} />)
      )}
      {stores ? (
        <>
          <KpiCard label="New signups" value={numStr(stores.signups.cur)} delta={stores.signups.delta} spark={stores.series.map(p => p.current)} href="/tenants?tab=list" />
          <KpiCard
            label="Live stores"
            value={numStr(stores.status.live)}
            sub={stores.conversion.cur == null ? 'no new stores this period' : `${pctStr(stores.conversion.cur * 100, 0)} of new stores went live`}
            href="/tenants?tab=list&status=active"
          />
        </>
      ) : (
        ['New signups', 'Live stores'].map(l => <KpiCard key={l} label={l} value="–" sub={na} />)
      )}
      {usage ? (
        <>
          <KpiCard label="Messages sent" value={numStr(usage.messages.total.cur)} delta={usage.messages.total.delta} spark={usage.series.map(p => p.messages)} href="/pricing?tab=message-pricing" />
          <KpiCard label="AI calls" value={numStr(usage.ai.calls.cur)} delta={usage.ai.calls.delta} spark={usage.series.map(p => p.ai)} href="/pricing?tab=ai" />
        </>
      ) : (
        ['Messages sent', 'AI calls'].map(l => <KpiCard key={l} label={l} value="–" sub={na} />)
      )}
    </div>
  )
}
