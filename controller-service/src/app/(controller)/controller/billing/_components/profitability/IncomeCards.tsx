import { DashCard, DeltaChip, MetricList } from '@/components/admin/dashboard'
import { DonutSplit } from '@/components/admin/kit/charts'
import { rsCompact } from '@/components/admin/kit/format'
import type { Income } from '@controller/lib/overviews/profitability'
import { GROUP_LABEL, SERIES_COLORS, asPct } from '../../../_components/overview/palette'
import { inr, plural } from './palette'

/** Each income stream's share and its change. */
export function IncomeStreamsCard({ income }: { income: Income }) {
  const live = income.streams.filter(s => s.cur > 0)
  return (
    <DashCard className="h-full" title="Income by stream" hint="subscriptions, wallet usage and commission billed">
      {income.streams.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">Nothing billed in this period.</p>
      ) : (
        <>
          {live.length > 0 && (
            <DonutSplit size={120} centerValue={rsCompact(income.total.cur)} centerLabel="billed" segments={live.map((s, i) => ({ label: s.label, value: s.cur, color: SERIES_COLORS[i % SERIES_COLORS.length] }))} />
          )}
          <MetricList className="mt-3" metrics={income.streams.map(s => ({ label: s.label, hint: GROUP_LABEL[s.group], value: inr(s.cur), delta: asPct(s.delta) }))} />
        </>
      )}
    </DashCard>
  )
}

/** Wallet cash: what stores loaded (received, but income only once spent) and what the wallets still hold. */
export function WalletCashCard({ income }: { income: Income }) {
  const g = income.groups
  return (
    <DashCard className="h-full" title="Cash and income groups" hint="top-ups are cash received, counted as income when spent">
      <dl className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <dt className="text-[11px] text-foreground-muted">Wallet top-ups</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            <span className="text-lg font-semibold tabular-nums text-foreground">{inr(income.topups.cur)}</span>
            <DeltaChip value={asPct(income.topups.delta)} />
          </dd>
          <dd className="text-[11px] text-foreground-muted">{plural(income.topup_count, 'top-up')}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-foreground-muted">Held in wallets now</dt>
          <dd className="text-lg font-semibold tabular-nums text-foreground">{inr(income.wallet_balance)}</dd>
          <dd className="text-[11px] text-foreground-muted">owed back as usage</dd>
        </div>
      </dl>
      <MetricList
        className="mt-4"
        metrics={(['subscriptions', 'usage', 'commission'] as const).map(k => ({ label: GROUP_LABEL[k], value: inr(g[k].cur), delta: asPct(g[k].delta) }))}
      />
    </DashCard>
  )
}
