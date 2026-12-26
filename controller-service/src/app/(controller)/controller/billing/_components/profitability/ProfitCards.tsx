import { useTranslations } from 'next-intl'
import { DashCard, MetricList } from '@/components/admin/dashboard'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { rsCompact } from '@/components/admin/kit/format'
import { SPEND_GROUPS, flowSeries, netProfit, type Income, type Spend, type SpendGroup } from '@controller/lib/overviews/profitability'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { KpiCard } from '../../../_components/overview/KpiCard'
import { asPct } from '../../../_components/overview/palette'
import { spendGroupText } from './groups'
import { FLOW_COLOR, SPEND_COLOR, inr, pctOf } from './palette'
import type { Translate } from '@controller/components/controller/infrastructure/format'

/** How a group's figure is known this period: all from bills, partly, or not at all. */
export function basisNote(spend: Spend, group: SpendGroup, otherwise: string, words = { all: 'from bills', partly: 'partly from bills' }): string {
  const ls = spend.lines.filter(l => l.group === group && l.cur > 0)
  const billed = ls.filter(l => l.basis === 'billed').length
  if (!ls.length || !billed) return otherwise
  return billed === ls.length ? words.all : words.partly
}

/** Two rows of four: income, spend, profit and margin; then spend by group and the wallet cash. */
export function ProfitKpis({ income, spend, storeName, overhead }: { income: Income | null; spend: Spend | null; storeName?: string | null; overhead?: number | null }) {
  const t = useTranslations('controller.console')
  const NA = t('profitability.profit.unavailable')
  const note = (s: Spend, group: SpendGroup, otherwise: string) => basisNote(s, group, otherwise, { all: t('profitability.profit.fromBills'), partly: t('profitability.profit.partlyFromBills') })
  const flow = income && spend ? flowSeries(income, spend) : null
  const profit = income && spend ? netProfit(income.total, spend.total) : null
  // A figure that could not be read keeps its place, as a dash.
  const off = (key: string, kpi: string) => <KpiCard key={key} label={t(`profitability.kpi.${kpi}`)} value="–" sub={NA} />
  return (
    <WidgetArea area="console.profitability.kpis" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {income ? (
        <KpiCard key="income" label={storeName ? t('profitability.profit.incomeOf', { store: storeName }) : t('profitability.kpi.income')} value={inr(income.total.cur)} delta={income.total.delta} spark={flow?.map(p => p.income)} />
      ) : (
        off('income', 'income')
      )}
      {spend ? (
        <KpiCard
          key="spend"
          label={storeName ? t('profitability.profit.spendOf', { store: storeName }) : t('profitability.kpi.spend')}
          value={inr(spend.total.cur)}
          delta={spend.total.delta}
          invert
          spark={flow?.map(p => p.spend)}
          sub={spend.credits.total.cur ? t('profitability.profit.creditsPaid', { credits: inr(-spend.credits.total.cur), paid: inr(spend.cash_out.cur) }) : undefined}
        />
      ) : (
        off('spend', 'spend')
      )}
      {profit ? (
        <KpiCard
          key="profit"
          label={t('profitability.kpi.profit')}
          value={inr(profit.cur)}
          delta={profit.delta}
          spark={flow?.map(p => p.profit)}
          sub={overhead ? t('profitability.profit.afterOverhead', { amount: inr(profit.cur - overhead), overhead: inr(overhead) }) : t('profitability.profit.was', { amount: inr(profit.prev) })}
        />
      ) : (
        off('profit', 'profit')
      )}
      {profit ? (
        <KpiCard key="margin" label={t('profitability.kpi.margin')} value={pctOf(profit.margin)} sub={profit.margin_prev == null ? t('profitability.profit.ofIncome') : t('profitability.profit.ofIncomeWas', { pct: pctOf(profit.margin_prev) })} />
      ) : (
        off('margin', 'margin')
      )}
      {spend ? <KpiCard key="ai_providers" label={t('profitability.kpi.aiProviders')} value={inr(spend.groups.ai.cur)} delta={spend.groups.ai.delta} invert sub={note(spend, 'ai', t('profitability.profit.perCallCost'))} /> : off('ai_providers', 'aiProviders')}
      {spend ? <KpiCard key="cloud" label={t('profitability.kpi.cloud')} value={inr(spend.groups.cloud.cur)} delta={spend.groups.cloud.delta} invert sub={note(spend, 'cloud', t('profitability.profit.estimatedAws'))} /> : off('cloud', 'cloud')}
      {spend ? <KpiCard key="messaging" label={t('profitability.kpi.messaging')} value={inr(spend.groups.messaging.cur)} delta={spend.groups.messaging.delta} invert sub={note(spend, 'messaging', t('profitability.profit.estimated'))} /> : off('messaging', 'messaging')}
      {income ? (
        <KpiCard
          key="wallet_topups"
          label={t('profitability.kpi.walletTopups')}
          value={inr(income.topups.cur)}
          delta={income.topups.delta}
          sub={t('profitability.profit.topupsHeld', { count: income.topup_count, formatted: income.topup_count.toLocaleString('en-IN'), held: inr(income.wallet_balance) })}
        />
      ) : (
        off('wallet_topups', 'walletTopups')
      )}
    </WidgetArea>
  )
}

const flowSeriesDefs = (t: Translate): SeriesDef[] => [
  { key: 'income', label: t('profitability.kpi.income'), color: FLOW_COLOR.income, kind: 'bar', axis: 'money', on: true },
  { key: 'spend', label: t('profitability.kpi.spend'), color: FLOW_COLOR.spend, kind: 'line', axis: 'money', on: true },
  { key: 'profit', label: t('profitability.kpi.profit'), color: FLOW_COLOR.profit, kind: 'line', axis: 'money', on: true },
]

/** Income against spend over the period, with the profit line. */
// i18n-keys: controller.console.profitability.profit.by.*
export function FlowTrendCard({ income, spend, className = '' }: { income: Income; spend: Spend; className?: string }) {
  const t = useTranslations('controller.console')
  const profit = netProfit(income.total, spend.total)
  return (
    <DashCard className={`h-full ${className}`} title={t('profitability.cards.incomeVsSpend')} hint={t(`profitability.profit.by.${income.bucket}`)}>
      <dl className="mb-3 grid grid-cols-3 gap-3">
        {(
          [
            [t('profitability.kpi.income'), income.total.cur],
            [t('profitability.kpi.spend'), spend.total.cur],
            [t('profitability.kpi.profit'), profit.cur],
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
        series={flowSeriesDefs(t)}
        ariaLabel={t('profitability.profit.flowAria')}
        points={flowSeries(income, spend).map(p => ({ label: p.bucket, income: p.income, spend: p.spend, profit: p.profit }))}
      />
    </DashCard>
  )
}

/** Spend by group, with how much of it is recorded and how much estimated. */
export function SpendMixCard({ spend }: { spend: Spend }) {
  const t = useTranslations('controller.console')
  const live = SPEND_GROUPS.filter(g => spend.groups[g].cur > 0)
  return (
    <DashCard className="h-full" title={t('profitability.cards.whereMoneyGoes')} hint={t('profitability.profit.spendByGroup')}>
      {spend.total.cur === 0 && spend.total.prev === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('profitability.noSpend')}</p>
      ) : (
        <>
          {live.length > 0 && (
            <DonutSplit size={120} centerValue={rsCompact(spend.total.cur)} centerLabel={t('profitability.profit.spent')} segments={live.map(g => ({ label: spendGroupText(t, g), value: spend.groups[g].cur, color: SPEND_COLOR[g] }))} />
          )}
          <MetricList
            className="mt-3"
            metrics={SPEND_GROUPS.map(g => ({ label: spendGroupText(t, g), value: inr(spend.groups[g].cur), delta: asPct(spend.groups[g].delta), invertDelta: true }))}
          />
          <p className="mt-3 text-[11px] text-foreground-muted">
            {t('profitability.profit.basis', { billed: inr(spend.basis.billed), recorded: inr(spend.basis.recorded), estimated: inr(spend.basis.estimated) })}
          </p>
        </>
      )}
    </DashCard>
  )
}
