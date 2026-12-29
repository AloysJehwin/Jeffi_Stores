'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { AttentionList } from '@/components/admin/overview/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import { Kpi, Section, Table, money, count, pct, type Col } from '@/components/admin/channels/ui'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { TrendChart, RankedBars, type SeriesDef } from '@/components/admin/dashboard/Charts'
import type { EcomBillingOverview as Data } from '@controller/lib/overviews/ecom-billing'
import { lineKindText } from '@controller/components/admin/ecom/detail/BillingTables'
import { money as moneyIn, otherSalesText } from '@controller/components/admin/ecom/cells'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { attentionItems } from '../../_components/console-text'
import { ECOM_BILLING_INSIGHTS } from '../../_components/ecom-insights'
import { OverviewShell, dateIn, useEcomOverview } from '../../_components/overview-shell'
import { BillingOverviewLoading } from '../../_components/skeletons'

type Renewal = Data['renewals_7d'][number]
type Plan = Data['by_plan'][number]
type Kind = Data['by_kind'][number]

const seriesFor = (t: Translate): SeriesDef[] => [
  { key: 'gmv', label: t('billing.overview.series.gmv'), color: 'rgb(16 185 129)', kind: 'area', axis: 'money', on: true },
  { key: 'commission', label: t('billing.overview.series.commission'), color: 'rgb(59 130 246)', kind: 'line', axis: 'money', on: true },
  {
    key: 'subscriptions',
    label: t('billing.overview.series.subscriptions'),
    color: 'rgb(168 85 247)',
    kind: 'bar',
    axis: 'money',
    on: true,
  },
  { key: 'wallet_usage', label: t('billing.overview.series.walletUsage'), color: 'rgb(224 123 63)', kind: 'line', axis: 'money' },
]

/** Of the collected total, what was charged in other currencies, in their own (each at its charge's rate in the total). */
const inOwnText = (t: Translate, other: Data['current']['collected_other'] | undefined, locale: string) =>
  other?.length ? t('billing.overview.kpi.inOwn', { amounts: other.map(o => moneyIn(o.amount, o.currency, 2, locale)).join(', ') }) : null

// i18n-keys: controller.console.billing.overview.intervals.*
const renewalCols = (t: Translate, locale: string): Col<Renewal>[] => [
  {
    key: 'name',
    label: t('billing.overview.cols.store'),
    render: r => (
      <Link href={`/billing/${r.id}`} className="font-medium text-foreground hover:text-accent-600 max-md:relative max-md:hit-44">
        {r.name}
      </Link>
    ),
  },
  {
    key: 'for',
    label: t('billing.overview.cols.for'),
    render: r => (r.what ? <span className="break-words">{r.what}</span> : <span className="capitalize">{r.plan ? t('billing.overview.planName', { plan: r.plan }) : '-'}</span>),
  },
  {
    key: 'interval',
    label: t('billing.overview.cols.billing'),
    render: r => <span className="capitalize">{t.has(`billing.overview.intervals.${r.interval}`) ? t(`billing.overview.intervals.${r.interval}`) : r.interval}</span>,
  },
  { key: 'due', label: t('billing.overview.cols.due'), render: r => dateIn(r.due, locale), sort: r => r.due },
  { key: 'amount', label: t('billing.overview.cols.amount'), num: true, render: r => (r.own != null ? moneyIn(r.own, r.currency, 2, locale) : money(r.amount)), sort: r => r.amount },
]

const planCols = (t: Translate): Col<Plan>[] => [
  { key: 'name', label: t('billing.overview.cols.plan'), render: r => r.name },
  { key: 'price', label: t('billing.overview.cols.priceMonth'), num: true, render: r => money(r.price) },
  { key: 'paying', label: t('billing.overview.cols.paying'), num: true, render: r => count(r.paying), sort: r => r.paying },
  { key: 'mrr', label: t('billing.overview.cols.mrr'), num: true, render: r => money(r.mrr), sort: r => r.mrr },
  { key: 'arr', label: t('billing.overview.cols.arr'), num: true, render: r => money(r.arr), sort: r => r.arr },
]

const kindCols = (t: Translate): Col<Kind>[] => [
  { key: 'kind', label: t('billing.overview.cols.line'), render: r => lineKindText(t, r.kind) ?? r.kind },
  { key: 'active', label: t('billing.overview.cols.active'), num: true, render: r => count(r.lines.active), sort: r => r.lines.active },
  { key: 'trial', label: t('billing.overview.cols.trial'), num: true, render: r => count(r.lines.trial), sort: r => r.lines.trial },
  { key: 'awaiting', label: t('billing.overview.cols.notPaid'), num: true, render: r => count(r.lines.awaiting), sort: r => r.lines.awaiting },
  { key: 'legacy', label: t('billing.overview.cols.walletLegacy'), num: true, render: r => count(r.lines.legacy), sort: r => r.lines.legacy },
  { key: 'mrr', label: t('billing.overview.cols.mrr'), num: true, render: r => money(r.mrr), sort: r => r.mrr },
  { key: 'collected', label: t('billing.overview.cols.collected'), num: true, render: r => money(r.collected), sort: r => r.collected },
  { key: 'change', label: t('billing.overview.cols.vsBefore'), num: true, render: r => pct(r.delta, 0), sort: r => r.delta ?? 0 },
]

const WORKSPACE_STATES = [
  ['active', 'green'],
  ['authenticated', 'blue'],
  ['created', 'amber'],
  ['pending', 'amber'],
  ['halted', 'red'],
  ['cancelled', 'muted'],
] as const

const STORE_STATES = [
  ['active', 'green'],
  ['authenticated', 'blue'],
  ['created', 'amber'],
  ['halted', 'red'],
  ['cancelled', 'muted'],
] as const

// i18n-keys: controller.console.billing.overview.states.*
export default function EcomBillingOverview() {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const o = useEcomOverview<Data>('/api/admin/ecom/billing/overview')
  return (
    <OverviewShell {...o} skeleton={<BillingOverviewLoading />} insights={ECOM_BILLING_INSIGHTS}>
      {d => {
        const w = d.current.wallet
        return (
          <>
            <WidgetArea area="console.billing.overview.kpis">
              <Kpi key="mrr" label={t('billing.overview.kpi.mrr')} value={money(d.snapshot.mrr)} sub={t('billing.overview.kpi.arr', { amount: money(d.snapshot.arr) })} highlight />
              <Kpi
                key="paying_workspaces"
                label={t('billing.overview.kpi.payingWorkspaces')}
                value={count(d.snapshot.paying)}
                sub={[t('billing.overview.kpi.stores', { count: count(d.snapshot.paying_stores) }), d.snapshot.arpa == null ? null : t('billing.overview.kpi.each', { amount: money(d.snapshot.arpa) })].filter(Boolean).join(' · ')}
              />
              <Kpi key="new_mrr" label={t('billing.overview.kpi.newMrr')} value={money(d.current.new_mrr)} delta={d.deltas.new_mrr} />
              <Kpi
                key="churned_mrr"
                label={t('billing.overview.kpi.churnedMrr')}
                value={money(d.current.churned_mrr)}
                delta={d.deltas.churned_mrr}
                invert
                sub={t('billing.overview.kpi.stores', { count: count(d.current.churned_stores) })}
              />
              <Kpi
                key="net_new_mrr"
                label={t('billing.overview.kpi.netNewMrr')}
                value={money(d.current.net_new_mrr)}
                sub={t('billing.overview.kpi.was', { amount: money(d.previous.net_new_mrr) })}
              />
              <Kpi key="mrr_churn" label={t('billing.overview.kpi.mrrChurn')} value={pct(d.snapshot.mrr_churn_rate)} sub={t('billing.overview.kpi.ofMrrAtStart')} />
              <Kpi
                key="subscriptions"
                label={t('billing.overview.series.subscriptions')}
                value={money(d.current.collected)}
                delta={d.deltas.collected}
                sub={[
                  d.current.subscription_refunds
                    ? t('billing.overview.kpi.chargesRefunded', { count: count(d.current.charges), amount: money(d.current.subscription_refunds) })
                    : t('billing.overview.kpi.charges', { count: count(d.current.charges) }),
                  inOwnText(t, d.current.collected_other, locale),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
              <Kpi
                key="gmv"
                label={t('billing.overview.series.gmv')}
                value={money(d.current.gmv)}
                delta={d.deltas.gmv}
                sub={[t('billing.overview.kpi.payments', { count: count(d.current.orders) }), otherSalesText(t, d.current.gmv_other, locale)].filter(Boolean).join(' · ')}
              />
              <Kpi
                key="commission"
                label={t('billing.overview.series.commission')}
                value={money(d.current.commission)}
                delta={d.deltas.commission}
                sub={t('billing.overview.kpi.fees', { amount: money(d.current.gateway_fees) })}
              />
              <Kpi
                key="wallet_topups"
                label={t('billing.overview.kpi.walletTopups')}
                value={money(w.topups)}
                delta={d.deltas.topups}
                sub={t('billing.overview.kpi.topups', { count: count(w.topup_count) })}
              />
              <Kpi
                key="messaging_revenue"
                label={t('billing.overview.kpi.messagingRevenue')}
                value={money(w.messaging, 2)}
                delta={d.deltas.messaging}
                sub={t('billing.overview.kpi.messagingChannels')}
              />
              <Kpi key="documents_revenue" label={t('billing.overview.kpi.documentsRevenue')} value={money(w.documents, 2)} sub={t('billing.overview.kpi.shipping', { amount: money(w.shipping, 2) })} />
              <Kpi
                key="servers_revenue"
                label={t('billing.overview.kpi.serversRevenue')}
                value={money(w.infra, 2)}
                delta={d.deltas.infra}
                sub={t('billing.overview.kpi.awsMargin', { cost: money(w.infra_cost, 2), margin: money(w.infra_margin, 2) })}
              />
            </WidgetArea>

            <WidgetArea area="console.billing.overview.trend" kind="blocks" cols={1} outside className="space-y-4">
            <AttentionList key="attention" items={attentionItems(t, d.attention)} />

            <Section key="revenue" title={t('billing.overview.revenueTitle')}>
              <TrendChart
                points={d.series.map(s => ({
                  label: s.bucket,
                  gmv: s.gmv,
                  commission: s.commission,
                  subscriptions: s.subscriptions,
                  wallet_usage: s.wallet_usage,
                }))}
                bucket={d.bucket}
                series={seriesFor(t)}
                ariaLabel={t('billing.overview.revenueAria')}
              />
            </Section>
            </WidgetArea>

            <WidgetArea area="console.billing.overview.split" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Section key="subscriptions" title={t('billing.overview.subscriptionsTitle')}>
                {(() => {
                  const ws = d.workspace_subscriptions
                  const onBilling = WORKSPACE_STATES.some(([k]) => ws[k] > 0)
                  const states = onBilling ? WORKSPACE_STATES : STORE_STATES
                  const counts: Record<string, number> = onBilling ? ws : d.subscriptions
                  return (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center text-xs">
                        {states.map(([k, tone]) => (
                          <div key={k} data-card="" className={`min-w-0 rounded-lg bg-surface-secondary p-2 ${onBilling ? '' : 'last:col-span-2 sm:last:col-span-1'}`}>
                            <p className="text-lg font-semibold text-foreground tabular-nums">{count(counts[k])}</p>
                            <span className={`${badgeCls(tone)} max-w-full !whitespace-normal break-words`}>{t(`billing.overview.states.${k}`)}</span>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-foreground-muted mt-3">
                        {onBilling
                          ? t('billing.overview.workspaceNote', { grace: count(ws.in_grace), changes: count(ws.replacements) })
                          : t('billing.overview.storeNote')}{' '}
                        {t('billing.overview.refunds', { amount: money(d.current.refunds) })}
                      </p>
                    </>
                  )
                })()}
              </Section>
              <Section key="mrr_by_plan" title={t('billing.overview.mrrByPlan')}>
                <RankedBars
                  items={d.by_plan.map(p => ({ name: p.name, value: p.mrr, sub: t('billing.overview.payingCount', { count: count(p.paying) }) }))}
                  unit={t('billing.overview.kpi.mrr')}
                />
              </Section>
            </WidgetArea>

            <WidgetArea area="console.billing.overview.tables" kind="blocks" cols={1} outside className="space-y-4">
            <Section key="lines" title={t('billing.overview.linesTitle')}>
              <Table rows={d.by_kind} cols={kindCols(t)} rowKey={r => r.kind} empty={t('billing.overview.noLines')} />
              <p className="text-xs text-foreground-muted mt-3">
                {t('billing.overview.linesNote')}
              </p>
            </Section>

            <Section key="plans" title={t('billing.overview.plansTitle')}>
              <Table rows={d.by_plan} cols={planCols(t)} rowKey={r => r.plan} empty={t('billing.overview.noPaying')} />
            </Section>

            <Section key="renewals" title={t('billing.overview.renewalsTitle')}>
              <Table
                rows={d.renewals_7d}
                cols={renewalCols(t, locale)}
                rowKey={r => r.id}
                empty={t('billing.overview.noRenewals')}
              />
            </Section>
            </WidgetArea>
          </>
        )
      }}
    </OverviewShell>
  )
}
