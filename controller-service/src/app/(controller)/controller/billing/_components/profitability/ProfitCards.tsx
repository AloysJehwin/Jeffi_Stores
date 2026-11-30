import { DashCard, MetricList } from '@/components/admin/dashboard'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { rsCompact } from '@/components/admin/kit/format'
import { SPEND_GROUPS, SPEND_GROUP_LABEL, flowSeries, netProfit, type Income, type Spend, type SpendGroup } from '@controller/lib/overviews/profitability'
import { KpiCard } from '../../../_components/overview/HeadlineKpis'
import { asPct } from '../../../_components/overview/palette'
import { FLOW_COLOR, SPEND_COLOR, inr, pctOf, plural } from './palette'

const NA = 'Unavailable right now'

/** How a group's figure is known this period: all from bills, partly, or not at all. */
export function basisNote(spend: Spend, group: SpendGroup, otherwise: string): string {
  const ls = spend.lines.filter(l => l.group === group && l.cur > 0)
  const billed = ls.filter(l => l.basis === 'billed').length
  if (!ls.length || !billed) return otherwise
  return billed === ls.length ? 'from bills' : 'partly from bills'
}

/** Two rows of four: income, spend, profit and margin; then spend by group and the wallet cash. */
export function ProfitKpis({ income, spend, storeName, overhead }: { income: Income | null; spend: Spend | null; storeName?: string | null; overhead?: number | null }) {
  const flow = income && spend ? flowSeries(income, spend) : null
  const profit = income && spend ? netProfit(income.total, spend.total) : null
  const of = storeName ? ` · ${storeName}` : ''
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {income ? (
        <KpiCard label={`Income${of}`} value={inr(income.total.cur)} delta={income.total.delta} spark={flow?.map(p => p.income)} />
      ) : (
        <KpiCard label="Income" value="–" sub={NA} />
      )}
      {spend ? (
        <KpiCard
          label={`Spend${of}`}
          value={inr(spend.total.cur)}
          delta={spend.total.delta}
          invert
          spark={flow?.map(p => p.spend)}
          sub={spend.credits.total.cur ? `${inr(-spend.credits.total.cur)} credits · ${inr(spend.cash_out.cur)} paid` : undefined}
        />
      ) : (
        <KpiCard label="Spend" value="–" sub={NA} />
      )}
      {profit ? (
        <>
          <KpiCard
            label="Profit"
            value={inr(profit.cur)}
            delta={profit.delta}
            spark={flow?.map(p => p.profit)}
            sub={overhead ? `${inr(profit.cur - overhead)} after ${inr(overhead)} overhead` : `was ${inr(profit.prev)}`}
          />
          <KpiCard label="Margin" value={pctOf(profit.margin)} sub={profit.margin_prev == null ? 'of income' : `of income, was ${pctOf(profit.margin_prev)}`} />
        </>
      ) : (
        ['Profit', 'Margin'].map(l => <KpiCard key={l} label={l} value="–" sub={NA} />)
      )}
      {spend ? (
        <>
          <KpiCard label="AI providers" value={inr(spend.groups.ai.cur)} delta={spend.groups.ai.delta} invert sub={basisNote(spend, 'ai', 'per-call cost')} />
          <KpiCard label="Cloud" value={inr(spend.groups.cloud.cur)} delta={spend.groups.cloud.delta} invert sub={basisNote(spend, 'cloud', 'estimated: AWS servers')} />
          <KpiCard label="Messaging" value={inr(spend.groups.messaging.cur)} delta={spend.groups.messaging.delta} invert sub={basisNote(spend, 'messaging', 'estimated')} />
        </>
      ) : (
        ['AI providers', 'Cloud', 'Messaging'].map(l => <KpiCard key={l} label={l} value="–" sub={NA} />)
      )}
      {income ? (
        <KpiCard label="Wallet top-ups" value={inr(income.topups.cur)} delta={income.topups.delta} sub={`${plural(income.topup_count, 'top-up')} · ${inr(income.wallet_balance)} held`} />
      ) : (
        <KpiCard label="Wallet top-ups" value="–" sub={NA} />
      )}
    </div>
  )
}

const FLOW_SERIES: SeriesDef[] = [
  { key: 'income', label: 'Income', color: FLOW_COLOR.income, kind: 'bar', axis: 'money', on: true },
  { key: 'spend', label: 'Spend', color: FLOW_COLOR.spend, kind: 'line', axis: 'money', on: true },
  { key: 'profit', label: 'Profit', color: FLOW_COLOR.profit, kind: 'line', axis: 'money', on: true },
]

/** Income against spend over the period, with the profit line. */
export function FlowTrendCard({ income, spend, className = '' }: { income: Income; spend: Spend; className?: string }) {
  const profit = netProfit(income.total, spend.total)
  return (
    <DashCard className={`h-full ${className}`} title="Income vs spend" hint={`by ${income.bucket}`}>
      <dl className="mb-3 grid grid-cols-3 gap-3">
        {(
          [
            ['Income', income.total.cur],
            ['Spend', spend.total.cur],
            ['Profit', profit.cur],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[11px] text-foreground-muted">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-foreground [overflow-wrap:anywhere]">{inr(v)}</dd>
          </div>
        ))}
      </dl>
      <TrendChart
        height={220}
        bucket={income.bucket}
        series={FLOW_SERIES}
        ariaLabel="Income, spend and profit over time"
        points={flowSeries(income, spend).map(p => ({ label: p.bucket, income: p.income, spend: p.spend, profit: p.profit }))}
      />
    </DashCard>
  )
}

/** Spend by group, with how much of it is recorded and how much estimated. */
export function SpendMixCard({ spend }: { spend: Spend }) {
  const live = SPEND_GROUPS.filter(g => spend.groups[g].cur > 0)
  return (
    <DashCard className="h-full" title="Where the money goes" hint="spend by group">
      {spend.total.cur === 0 && spend.total.prev === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">No spend recorded in this period.</p>
      ) : (
        <>
          {live.length > 0 && (
            <DonutSplit size={120} centerValue={rsCompact(spend.total.cur)} centerLabel="spent" segments={live.map(g => ({ label: SPEND_GROUP_LABEL[g], value: spend.groups[g].cur, color: SPEND_COLOR[g] }))} />
          )}
          <MetricList
            className="mt-3"
            metrics={SPEND_GROUPS.map(g => ({ label: SPEND_GROUP_LABEL[g], value: inr(spend.groups[g].cur), delta: asPct(spend.groups[g].delta), invertDelta: true }))}
          />
          <p className="mt-3 text-[11px] text-foreground-muted">
            {inr(spend.basis.billed)} billed · {inr(spend.basis.recorded)} recorded · {inr(spend.basis.estimated)} estimated
          </p>
        </>
      )}
    </DashCard>
  )
}
