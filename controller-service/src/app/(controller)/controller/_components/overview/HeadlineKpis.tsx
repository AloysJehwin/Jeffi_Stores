import { useTranslations } from 'next-intl'
import { numStr, pctStr, rs } from '@/components/admin/kit/format'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { HomeRevenue, HomeStores, HomeUsage } from '@controller/lib/overviews/controller-home'
import { KpiCard } from './KpiCard'

/** Two rows of four: money, then stores and usage. Each card adjusts on its own; a missing loader keeps its card's place. */
export function HeadlineKpis({ stores, revenue, usage }: { stores: HomeStores | null; revenue: HomeRevenue | null; usage: HomeUsage | null }) {
  const t = useTranslations('controller.console')
  const na = t('overview.unavailable')
  const off = (key: string, label: string) => <KpiCard key={key} label={label} value="–" sub={na} />
  return (
    <WidgetArea area="console.overview.kpis" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {revenue ? <KpiCard key="platform_revenue" label={t('overview.kpi.platformRevenue')} value={rs(revenue.total.cur)} delta={revenue.total.delta} spark={revenue.series.map(p => p.current)} href="/billing" /> : off('platform_revenue', t('overview.kpi.platformRevenue'))}
      {revenue ? <KpiCard key="mrr" label={t('overview.kpi.mrr')} value={rs(revenue.mrr)} sub={t('overview.recurring')} href="/billing?tab=list" /> : off('mrr', t('overview.kpi.mrr'))}
      {revenue ? <KpiCard key="wallet_topups" label={t('overview.kpi.walletTopups')} value={rs(revenue.wallet.topups.cur)} delta={revenue.wallet.topups.delta} spark={revenue.wallet.series.map(p => p.topups)} href="/billing" /> : off('wallet_topups', t('overview.kpi.walletTopups'))}
      {revenue ? <KpiCard key="wallet_spend" label={t('overview.kpi.walletSpend')} value={rs(revenue.wallet.spend.cur)} delta={revenue.wallet.spend.delta} spark={revenue.wallet.series.map(p => p.spend)} href="/billing" /> : off('wallet_spend', t('overview.kpi.walletSpend'))}
      {stores ? <KpiCard key="new_signups" label={t('overview.kpi.newSignups')} value={numStr(stores.signups.cur)} delta={stores.signups.delta} spark={stores.series.map(p => p.current)} href="/tenants?tab=list" /> : off('new_signups', t('overview.kpi.newSignups'))}
      {stores ? (
        <KpiCard
          key="live_stores"
          label={t('overview.kpi.liveStores')}
          value={numStr(stores.status.live)}
          sub={stores.conversion.cur == null ? t('overview.noNewStores') : t('overview.wentLiveShare', { percent: pctStr(stores.conversion.cur * 100, 0) })}
          href="/tenants?tab=list&status=active"
        />
      ) : (
        off('live_stores', t('overview.kpi.liveStores'))
      )}
      {usage ? <KpiCard key="messages_sent" label={t('overview.kpi.messagesSent')} value={numStr(usage.messages.total.cur)} delta={usage.messages.total.delta} spark={usage.series.map(p => p.messages)} href="/pricing?tab=message-pricing" /> : off('messages_sent', t('overview.kpi.messagesSent'))}
      {usage ? <KpiCard key="ai_calls" label={t('overview.kpi.aiCalls')} value={numStr(usage.ai.calls.cur)} delta={usage.ai.calls.delta} spark={usage.series.map(p => p.ai)} href="/pricing?tab=ai" /> : off('ai_calls', t('overview.kpi.aiCalls'))}
    </WidgetArea>
  )
}
