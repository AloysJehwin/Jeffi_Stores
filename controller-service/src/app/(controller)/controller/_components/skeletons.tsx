import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection, LoadingTable, LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { PERIOD_PRESETS } from '@/lib/overview/period'
import { presetLabel } from './console-text'

// Loading screens for the platform's ecom pages: the list pages open on their Overview tab, so these
// mirror each overview (period bar, KPIs, sections) with real labels. Server-safe; the overviews reuse
// the bodies while their data loads.

/** The overview's period bar: presets with the default (30 days) on, the dates shimmering. */
export function PeriodBarLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex w-fit h-control max-w-full overflow-x-auto gap-0.5 p-0.5 bg-surface-elevated border border-border-default rounded-lg">
        {PERIOD_PRESETS.map(p => (
          <span key={p.id} className={`flex items-center px-2.5 text-xs font-medium rounded-md whitespace-nowrap ${p.id === '30d' ? 'bg-accent-500 text-white' : 'text-foreground-muted'}`}>
            {presetLabel(t, p.id)}
          </span>
        ))}
      </div>
      <div className="flex items-center gap-1 text-xs">
        <Sk className="h-control w-32 rounded-lg" />
        <span className="text-foreground-muted">{t('skeletons.to')}</span>
        <Sk className="h-control w-32 rounded-lg" />
      </div>
      <Sk className="h-3 w-40" />
    </div>
  )
}

/** A list page on its Overview tab: header, the two tabs, the period bar and the overview body. */
export function EcomListLoading({ title, description, listLabel, extraTabs = [], children }: { title: string; description: string; listLabel: string; extraTabs?: string[]; children: ReactNode }) {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={title} description={description}>
      <LoadingTabs tabs={[t('overview.tab'), listLabel, ...extraTabs]} active={0} />
      <div className="space-y-4">
        <PeriodBarLoading />
        {children}
      </div>
    </PageLoading>
  )
}

function Grid2({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{children}</div>
}

function Bars({ title }: { title: string }) {
  return (
    <LoadingSection title={title}>
      <div className="space-y-3">
        {['w-full', 'w-4/5', 'w-3/5', 'w-2/5'].map(w => (
          <div key={w} className="space-y-1.5">
            <Sk className="h-3 w-24" />
            <Sk className={`h-2.5 rounded-full ${w}`} />
          </div>
        ))}
      </div>
    </LoadingSection>
  )
}

function TableSection({ title, columns, rows = 5, numeric }: { title: string; columns: string[]; rows?: number; numeric?: string[] }) {
  return (
    <LoadingSection title={title}>
      <LoadingTable columns={columns} rows={rows} numeric={numeric} bare />
    </LoadingSection>
  )
}

export function CustomersOverviewLoading() {
  const t = useTranslations('controller.console')
  const numbers = [t('skeletons.customers.payments'), t('skeletons.customers.gmv'), t('skeletons.customers.vsPrevious')]
  return (
    <>
      <LoadingKpis
        labels={[
          t('skeletons.customers.liveStores'),
          t('skeletons.customers.newSignups'),
          t('skeletons.customers.goneLive'),
          t('skeletons.customers.signupToLive'),
          t('skeletons.customers.churned'),
          t('skeletons.customers.inFunnel'),
        ]}
      />
      <LoadingChart title={t('skeletons.customers.signups')} />
      <Grid2>
        <LoadingSection title={t('skeletons.customers.byStatus')}>
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <Sk className="h-36 w-36 shrink-0 rounded-full" />
            <div className="w-full">
              <LoadingLines lines={6} />
            </div>
          </div>
        </LoadingSection>
        <Bars title={t('skeletons.customers.byPlan')} />
      </Grid2>
      <TableSection title={t('skeletons.customers.topByGmv')} columns={[t('tables.columns.store'), t('tables.columns.plan'), ...numbers]} numeric={numbers} />
    </>
  )
}

export function BillingOverviewLoading() {
  const t = useTranslations('controller.console')
  const mrr = t('skeletons.billing.mrr')
  const lineNumbers = [
    t('skeletons.billing.active'),
    t('skeletons.billing.trial'),
    t('skeletons.billing.notPaidYet'),
    t('skeletons.billing.walletLegacy'),
    mrr,
    t('skeletons.billing.collected'),
    t('skeletons.billing.vsBefore'),
  ]
  const planNumbers = [t('skeletons.billing.priceMonth'), t('skeletons.billing.paying'), mrr, t('skeletons.billing.arr')]
  const amount = t('skeletons.billing.amount')
  return (
    <>
      <LoadingKpis
        labels={[
          mrr,
          t('skeletons.billing.payingWorkspaces'),
          t('skeletons.billing.newMrr'),
          t('skeletons.billing.churnedMrr'),
          t('skeletons.billing.netNewMrr'),
          t('skeletons.billing.mrrChurn'),
          t('skeletons.billing.subscriptionsCollected'),
          t('skeletons.billing.storeGmv'),
          t('skeletons.billing.commission'),
          t('skeletons.billing.walletTopUps'),
          t('skeletons.billing.messagingRevenue'),
          t('skeletons.billing.documentsRevenue'),
          t('skeletons.billing.serversRevenue'),
        ]}
      />
      <LoadingChart title={t('skeletons.billing.revenueOverTime')} />
      <Grid2>
        <LoadingSection title={t('skeletons.billing.subscriptions')}>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Array.from({ length: 5 }).map((_, i) => <Sk key={i} className="h-14 rounded-lg last:col-span-2 sm:last:col-span-1" />)}
          </div>
        </LoadingSection>
        <Bars title={t('skeletons.billing.mrrByPlan')} />
      </Grid2>
      <TableSection title={t('skeletons.billing.subscriptionLines')} columns={[t('skeletons.billing.line'), ...lineNumbers]} numeric={lineNumbers} rows={4} />
      <TableSection title={t('skeletons.billing.plans')} columns={[t('tables.columns.plan'), ...planNumbers]} numeric={planNumbers} rows={4} />
      <TableSection title={t('skeletons.billing.renewals')} columns={[t('tables.columns.store'), t('skeletons.billing.for'), t('skeletons.billing.billing'), t('skeletons.billing.due'), amount]} numeric={[amount]} rows={4} />
    </>
  )
}

export function InstancesOverviewLoading() {
  const t = useTranslations('controller.console')
  const attempts = t('instances.columns.attempts')
  const usage = [t('instances.columns.files'), t('instances.columns.used'), t('instances.columns.quota'), t('instances.columns.usedPercent')]
  return (
    <>
      <LoadingKpis
        labels={[
          t('instances.kpi.provisioned'),
          t('instances.kpi.running'),
          t('instances.kpi.pooledDedicated'),
          t('instances.kpi.provisioningRuns'),
          t('instances.kpi.failedRuns'),
          t('instances.kpi.timeToProvision'),
          t('instances.kpi.openJobs'),
          t('instances.kpi.releaseDrift'),
          t('instances.kpi.releaseFailures'),
          t('instances.kpi.storageUsed'),
          t('instances.kpi.nearQuota'),
          t('instances.kpi.liveWithoutDb'),
        ]}
      />
      <TableSection
        title={t('instances.unfinishedJobs')}
        columns={[t('instances.columns.store'), t('instances.columns.step'), t('instances.columns.job'), attempts, t('instances.columns.lastError'), t('instances.columns.updated')]}
        numeric={[attempts]}
        rows={3}
      />
      <Grid2>
        <Bars title={t('instances.failingSteps')} />
        <Bars title={t('instances.byRegion')} />
      </Grid2>
      <TableSection title={t('instances.storageVsQuota')} columns={[t('instances.columns.store'), t('instances.columns.plan'), ...usage]} numeric={usage} />
    </>
  )
}

export function StoreStatusOverviewLoading() {
  const t = useTranslations('controller.console')
  const facts = [
    t('storeStatus.domains.verified'),
    t('storeStatus.domains.pending'),
    t('storeStatus.domains.verifying'),
    t('storeStatus.domains.failed'),
    t('storeStatus.adminCerts'),
    t('storeStatus.adminCertsExpiring'),
    t('storeStatus.casExpiring'),
    t('storeStatus.nextCaExpiry'),
  ]
  return (
    <>
      <LoadingKpis
        labels={[
          t('storeStatus.health.up'),
          t('storeStatus.health.degraded'),
          t('storeStatus.health.down'),
          t('storeStatus.health.suspended'),
          t('storeStatus.health.settingUp'),
          t('storeStatus.incidents'),
        ]}
      />
      <LoadingSection title={t('storeStatus.liveCheck')} lines={1} />
      <Grid2>
        <TableSection title={t('storeStatus.notUp')} columns={[t('storeStatus.columns.store'), t('storeStatus.columns.host'), t('storeStatus.columns.plan'), t('storeStatus.columns.state')]} rows={4} />
        <LoadingSection title={t('storeStatus.domainsAndCerts')}>
          <dl className="space-y-2 text-sm">
            {facts.map(l => (
              <div key={l} className="flex items-center justify-between gap-3">
                <dt className="text-foreground-secondary">{l}</dt>
                <dd><Sk className="h-3.5 w-10" /></dd>
              </div>
            ))}
          </dl>
        </LoadingSection>
      </Grid2>
      <TableSection title={t('storeStatus.incidentsInPeriod')} columns={[t('storeStatus.columns.when'), t('storeStatus.columns.store'), t('storeStatus.columns.what'), t('storeStatus.columns.detail')]} />
    </>
  )
}
