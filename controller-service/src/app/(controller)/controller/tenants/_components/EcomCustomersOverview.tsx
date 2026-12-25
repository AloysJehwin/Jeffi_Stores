'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { camel } from '@controller/components/admin/ecom/cells'
import { AttentionList } from '@/components/admin/overview/kit'
import { Kpi, Section, Table, Badge, money, count, pct, type Col } from '@/components/admin/channels/ui'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { TrendChart, DonutSplit, RankedBars, type SeriesDef } from '@/components/admin/dashboard/Charts'
import type { EcomCustomersOverview as Data } from '@controller/lib/overviews/ecom-customers'
import { ECOM_CUSTOMERS_INSIGHTS } from '../../_components/ecom-insights'
import { OverviewShell, label, useEcomOverview } from '../../_components/overview-shell'
import { CustomersOverviewLoading } from '../../_components/skeletons'
import { attentionItems } from '../../_components/console-text'

const STATUS_COLOR: Record<string, string> = {
  active: 'rgb(16 185 129)',
  pending_approval: 'rgb(234 179 8)',
  awaiting_payment: 'rgb(224 123 63)',
  provisioning: 'rgb(59 130 246)',
  suspended: 'rgb(239 68 68)',
  terminated: 'rgb(113 113 122)',
  rejected: 'rgb(168 85 247)',
}

type Top = Data['top_stores'][number]

export default function EcomCustomersOverview() {
  const o = useEcomOverview<Data>('/api/admin/ecom/customers/overview')
  const t = useTranslations('controller.console')
  const series: SeriesDef[] = [
    { key: 'signups', label: t('tenants.overview.series.signups'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
    { key: 'store_signups', label: t('tenants.overview.series.storeSignups'), color: 'rgb(16 185 129)', kind: 'line', axis: 'count', on: true },
  ]
  const topCols: Col<Top>[] = [
    {
      key: 'name',
      label: t('tenants.overview.columns.store'),
      render: r => (
        <Link href={`/tenants/${r.id}`} className="font-medium text-foreground hover:text-accent-600 max-md:relative max-md:hit-44">
          {r.name}
        </Link>
      ),
    },
    { key: 'plan', label: t('tenants.overview.columns.plan'), render: r => <span className="capitalize">{r.plan || '-'}</span> },
    { key: 'orders', label: t('tenants.overview.columns.payments'), num: true, render: r => count(r.orders), sort: r => r.orders },
    { key: 'gmv', label: t('tenants.overview.columns.gmv'), num: true, render: r => money(r.gmv), sort: r => r.gmv },
    {
      key: 'change',
      label: t('tenants.overview.columns.change'),
      num: true,
      render: r => (r.change == null ? '-' : <Badge tone={r.change >= 0 ? 'green' : 'red'}>{pct(r.change)}</Badge>),
    },
  ]
  // i18n-keys: controller.console.tenants.status.*
  const statusText = (s: string) => (t.has(`tenants.status.${camel(s)}`) ? t(`tenants.status.${camel(s)}`) : label(s))
  return (
    <OverviewShell {...o} skeleton={<CustomersOverviewLoading />} insights={ECOM_CUSTOMERS_INSIGHTS}>
      {d => (
        <>
          <WidgetArea area="console.tenants.overview.kpis">
            <Kpi
              key="live_stores"
              label={t('tenants.overview.liveStores')}
              value={count(d.snapshot.live_stores)}
              sub={t('tenants.overview.activeOfTotal', { active: count(d.snapshot.active), total: count(d.snapshot.total) })}
              highlight
            />
            <Kpi
              key="new_signups"
              label={t('tenants.overview.newSignups')}
              value={count(d.current.signups)}
              delta={d.deltas.signups}
              sub={t('tenants.overview.forStore', { count: count(d.current.store_signups) })}
            />
            <Kpi
              key="gone_live"
              label={t('tenants.overview.goneLive')}
              value={count(d.current.store_live)}
              delta={d.deltas.store_live}
              sub={t('tenants.overview.ofStoreSignups')}
            />
            <Kpi
              key="signup_to_live"
              label={t('tenants.overview.signupToLive')}
              value={pct(d.current.conversion)}
              sub={d.previous.conversion == null ? undefined : t('tenants.overview.was', { value: pct(d.previous.conversion) })}
            />
            <Kpi
              key="churned"
              label={t('tenants.overview.churned')}
              value={count(d.current.churned)}
              delta={d.deltas.churned}
              invert
              sub={t('tenants.overview.suspendedOrTerminated')}
            />
            <Kpi
              key="in_funnel"
              label={t('tenants.overview.inFunnel')}
              value={count(d.by_status.pending_approval + d.by_status.awaiting_payment + d.by_status.provisioning)}
              sub={t('tenants.overview.funnelStages')}
            />
          </WidgetArea>

          <WidgetArea area="console.tenants.overview.trend" kind="blocks" cols={1} outside className="space-y-4">
          <AttentionList key="attention" items={attentionItems(t, d.attention)} title={t('overview.needsAttention')} empty={t('overview.nothingNeedsAttention')} />

          <Section key="signups" title={t('tenants.overview.signups')}>
            <TrendChart
              points={d.series.map(s => ({ label: s.bucket, signups: s.signups, store_signups: s.store_signups }))}
              bucket={d.bucket}
              series={series}
              ariaLabel={t('tenants.overview.signupsChart')}
            />
          </Section>
          </WidgetArea>

          <WidgetArea area="console.tenants.overview.split" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Section key="by_status" title={t('tenants.overview.byStatus')}>
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <DonutSplit
                  segments={Object.entries(d.by_status)
                    .filter(([, n]) => n > 0)
                    .map(([s, n]) => ({ label: statusText(s), value: n, color: STATUS_COLOR[s] ?? 'rgb(113 113 122)' }))}
                  centerLabel={t('tenants.overview.tenants')}
                  centerValue={count(d.snapshot.total)}
                />
                <ul className="text-sm space-y-1 max-md:space-y-0 w-full">
                  {Object.entries(d.by_status).map(([s, n]) => (
                    <li key={s} className="flex justify-between gap-3 max-md:items-center">
                      <Link
                        href={`/tenants?tab=list&status=${s}`}
                        className="text-foreground-secondary hover:text-accent-600 max-md:flex max-md:min-h-control max-md:items-center"
                      >
                        {statusText(s)}
                      </Link>
                      <span className="tabular-nums text-foreground">{count(n)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Section>
            <Section key="by_plan" title={t('tenants.overview.byPlan')}>
              <RankedBars
                items={d.by_plan.map(p => ({
                  name: p.name,
                  value: p.active,
                  sub: p.mrr ? t('tenants.overview.planTotalMrr', { total: count(p.total), mrr: money(p.mrr) }) : t('tenants.overview.planTotal', { total: count(p.total) }),
                }))}
                unit={t('tenants.overview.activeUnit')}
              />
              <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                {(['store', 'both', 'services'] as const).map(k => (
                  <div key={k} data-card="" className="rounded-lg bg-surface-secondary p-2">
                    <p className="text-lg font-semibold text-foreground tabular-nums">{count(d.by_product[k])}</p>
                    <p className="text-foreground-muted break-words">
                      {k === 'store' ? t('tenants.overview.storeOnly') : k === 'both' ? t('tenants.overview.storeAndApi') : t('tenants.overview.apiOnly')}
                    </p>
                  </div>
                ))}
              </div>
            </Section>
          </WidgetArea>

          <WidgetArea area="console.tenants.overview.top" kind="blocks" cols={1}>
          <Section key="top_by_gmv" title={t('tenants.overview.topByGmv')}>
            <Table rows={d.top_stores} cols={topCols} rowKey={r => r.id} empty={t('tenants.overview.noPayments')} />
          </Section>
          </WidgetArea>
        </>
      )}
    </OverviewShell>
  )
}
