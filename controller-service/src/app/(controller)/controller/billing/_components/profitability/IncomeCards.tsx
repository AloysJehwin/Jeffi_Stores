import { useTranslations } from 'next-intl'
import { DashCard, DeltaChip, MetricList } from '@/components/admin/dashboard'
import { DonutSplit } from '@/components/admin/kit/charts'
import { rsCompact } from '@/components/admin/kit/format'
import type { Income } from '@controller/lib/overviews/profitability'
import { SERIES_COLORS, asPct } from '../../../_components/overview/palette'
import { inr } from './palette'

/** Each income stream's share and its change. */
// i18n-keys: controller.console.profitability.streams.*
// i18n-keys: controller.console.profitability.incomeGroups.*
export function IncomeStreamsCard({ income }: { income: Income }) {
  const t = useTranslations('controller.console')
  const live = income.streams.filter(s => s.cur > 0)
  const stream = (s: Income['streams'][number]) => (t.has(`profitability.streams.${s.stream}`) ? t(`profitability.streams.${s.stream}`) : s.label)
  return (
    <DashCard className="h-full" title={t('profitability.cards.incomeByStream')} hint={t('profitability.income.hint')}>
      {income.streams.length === 0 ? (
        <p className="py-8 text-center text-xs text-foreground-muted">{t('profitability.income.nothingBilled')}</p>
      ) : (
        <>
          {live.length > 0 && (
            <DonutSplit size={120} centerValue={rsCompact(income.total.cur)} centerLabel={t('profitability.income.billed')} segments={live.map((s, i) => ({ label: stream(s), value: s.cur, color: SERIES_COLORS[i % SERIES_COLORS.length] }))} />
          )}
          <MetricList className="mt-3" metrics={income.streams.map(s => ({ label: stream(s), hint: t(`profitability.incomeGroups.${s.group}`), value: inr(s.cur), delta: asPct(s.delta) }))} />
        </>
      )}
    </DashCard>
  )
}

/** Wallet cash: what stores loaded (received, but income only once spent) and what the wallets still hold. */
export function WalletCashCard({ income }: { income: Income }) {
  const t = useTranslations('controller.console')
  const g = income.groups
  return (
    <DashCard className="h-full" title={t('profitability.cards.cashGroups')} hint={t('profitability.income.cashHint')}>
      <dl className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <dt className="text-[11px] text-foreground-muted">{t('profitability.kpi.walletTopups')}</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            <span className="text-lg font-semibold tabular-nums text-foreground">{inr(income.topups.cur)}</span>
            <DeltaChip value={asPct(income.topups.delta)} />
          </dd>
          <dd className="text-[11px] text-foreground-muted">{t('profitability.income.topups', { count: income.topup_count, formatted: income.topup_count.toLocaleString('en-IN') })}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-foreground-muted">{t('profitability.income.heldNow')}</dt>
          <dd className="text-lg font-semibold tabular-nums text-foreground">{inr(income.wallet_balance)}</dd>
          <dd className="text-[11px] text-foreground-muted">{t('profitability.income.owedBack')}</dd>
        </div>
      </dl>
      <MetricList
        className="mt-4"
        metrics={(['subscriptions', 'usage', 'commission'] as const).map(k => ({ label: t(`profitability.incomeGroups.${k}`), value: inr(g[k].cur), delta: asPct(g[k].delta) }))}
      />
    </DashCard>
  )
}
