import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import type { TenantDetailData } from '@controller/lib/ecom/detail'
import { TenantStatus, dateIN, inr, inrHr } from '../cells'
import { apiServices, instanceStateLabel, isDeployed, plannedPlacement, type DetailSection } from './labels'

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5 min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium truncate" title={label}>{label}</p>
      <div className="mt-1 text-base sm:text-lg font-bold text-foreground tabular-nums leading-tight break-words">{value}</div>
      {sub && <p className="text-[11px] text-foreground-muted mt-0.5 break-words">{sub}</p>}
    </div>
  )
}

const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '—')

/** The numbers that belong to this detail page only, two tiles a row on a phone. */
export default function KpiStrip({ d, section }: { d: TenantDetailData; section: DetailSection }) {
  const { t, job, cost, row, fleet, fleetKnown, serversRunning } = d
  const tr = useTranslations('controller.console')
  const locale = useLocale()
  // i18n-keys: controller.console.tenantDetail.billingInterval.*
  // i18n-keys: controller.console.tenantDetail.subscriptionStatus.*
  // i18n-keys: controller.console.tenantDetail.jobState.*
  // i18n-keys: controller.console.tenantDetail.reviewState.*
  // i18n-keys: controller.console.tenantDetail.instanceState.*
  const word = (group: 'billingInterval' | 'subscriptionStatus' | 'jobState' | 'reviewState', v: string | null | undefined) =>
    v && tr.has(`tenantDetail.${group}.${v}`) ? tr(`tenantDetail.${group}.${v}`) : cap(v)
  const stateKey = `tenantDetail.instanceState.${t.instance_state}`
  const status = <TenantStatus status={t.status} />
  const statusSub =
    job && (job.status === 'running' || job.status === 'pending')
      ? tr('tenantDetail.kpi.provisioningStep', { step: codeLabel(tr, 'provisioningSteps', job.step) })
      : job?.status === 'failed'
        ? tr('tenantDetail.kpi.failedAt', { step: codeLabel(tr, 'provisioningSteps', job.step) })
        : isDeployed(t)
          ? tr('tenantDetail.kpi.instanceIs', { state: tr.has(stateKey) ? tr(stateKey).toLowerCase() : t.instance_state })
          : instanceStateLabel(t, job, tr)

  if (!d.isStore) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <Tile label={tr('tenantDetail.kpi.status')} value={status} sub={tr('tenantDetail.kpi.apiWorkspace')} />
        <Tile label={tr('tenantDetail.kpi.services')} value={<span className="text-sm">{apiServices(t, tr)}</span>} sub={d.kycPending ? tr('tenantDetail.kpi.reviewPending') : undefined} />
        <Tile label={tr('tenantDetail.kpi.wallet')} value={inr(row?.wallet_balance, 2)} />
        <Tile label={tr('tenantDetail.kpi.created')} value={<span className="text-sm">{dateIN(t.created_at, locale)}</span>} />
      </div>
    )
  }

  let servers: ReactNode = '—'
  let serversSub: ReactNode = tr('tenantDetail.kpi.readFromCluster')
  const platform = fleet?.platform
  if (platform) {
    // Jeffi Stores runs on the platform core, in its own namespace: nodes, not a store's servers.
    servers = tr('tenantDetail.kpi.nodes', { count: platform.nodes })
    serversSub = fleet?.pods.total ? tr('tenantDetail.kpi.coreReady', { ready: fleet.pods.ready, total: fleet.pods.total }) : tr('tenantDetail.kpi.platformCore')
  } else if (!isDeployed(t) && !fleet?.servers.length) {
    servers = t.status === 'terminated' ? tr('tenantDetail.kpi.removed') : tr('tenantDetail.kpi.noneYet')
    serversSub = plannedPlacement(t, d.spec, tr)
  } else if (fleetKnown) {
    const pods = fleet?.pods.total ? tr('tenantDetail.kpi.podsReady', { ready: fleet.pods.ready, total: fleet.pods.total }) : tr('tenantDetail.kpi.noPods')
    if (fleet?.placement === 'pool') {
      servers = tr('tenantDetail.kpi.sharedPool')
      serversSub = pods
    } else {
      servers = tr('tenantDetail.kpi.runningCount', { count: serversRunning ?? 0 })
      serversSub = fleet?.placement === 'dedicated' ? tr('tenantDetail.kpi.ownServer', { pods }) : pods
    }
  }

  const price = row?.price_inr_month ?? cost.priceMonth
  // Real bills are known (Jeffi Stores): show what it costs, and label the plan fee as what it is charged.
  const actual = cost.actualMtd != null
  const priceLabel = actual ? tr('tenantDetail.kpi.planFeeMonth') : tr('tenantDetail.kpi.priceMonth')
  const actualMtd = <Tile key="a" label={tr('tenantDetail.kpi.actualCost')} value={inr(cost.actualMtd)} sub={tr('tenantDetail.kpi.mtdProjected', { amount: inr(cost.actualMonth) })} />
  const tiles: Record<DetailSection, ReactNode[]> = {
    store: [
      <Tile key="s" label={tr('tenantDetail.kpi.status')} value={status} sub={statusSub} />,
      <Tile key="p" label={tr('tenantDetail.kpi.plan')} value={cap(t.plan)} sub={`${word('billingInterval', t.billing_interval)} · ${word('subscriptionStatus', t.subscription_status)}`} />,
      <Tile key="pr" label={priceLabel} value={price == null ? '—' : inr(price)} />,
      actual ? actualMtd : <Tile key="m" label={tr('tenantDetail.kpi.thisMonth')} value={cost.mtdEstimate == null ? '—' : inr(cost.mtdEstimate)} sub={tr('tenantDetail.kpi.infraEstimate')} />,
    ],
    instance: [
      <Tile key="sv" label={tr('tenantDetail.kpi.servers')} value={servers} sub={serversSub} />,
      <Tile key="pd" label={tr('tenantDetail.kpi.pods')} value={!fleetKnown ? '—' : fleet?.pods.total ? `${fleet.pods.ready}/${fleet.pods.total}` : tr('tenantDetail.kpi.none')} sub={tr('tenantDetail.kpi.readyTotal')} />,
      actual ? actualMtd : <Tile key="aws" label={tr('tenantDetail.kpi.awsMonth')} value={inr(cost.awsMonth)} />,
      actual ? <Tile key="am" label={tr('tenantDetail.kpi.projectedMonth')} value={inr(cost.actualMonth)} sub={tr('tenantDetail.kpi.atThisPace')} /> : <Tile key="r" label={tr('tenantDetail.kpi.infraRate')} value={inrHr(cost.priceHour)} sub={cost.priceHour == null ? tr('tenantDetail.kpi.noCompute') : undefined} />,
    ],
    status: [
      <Tile key="s" label={tr('tenantDetail.kpi.status')} value={status} sub={statusSub} />,
      <Tile key="sv" label={tr('tenantDetail.kpi.serving')} value={!fleetKnown ? '—' : fleet?.pods.total ? tr('tenantDetail.kpi.podCount', { ready: fleet.pods.ready, total: fleet.pods.total }) : tr('tenantDetail.kpi.noPods')} />,
      <Tile key="j" label={tr('tenantDetail.kpi.provisioning')} value={word('jobState', job?.status)} sub={job?.step ? codeLabel(tr, 'provisioningSteps', job.step) : undefined} />,
      <Tile key="k" label={tr('tenantDetail.kpi.review')} value={d.kycPending ? tr('tenantDetail.kpi.pending') : word('reviewState', d.kyc?.status)} />,
    ],
    billing: [
      <Tile key="pr" label={priceLabel} value={price == null ? '—' : inr(price)} />,
      actual ? <Tile key="am" label={tr('tenantDetail.kpi.actualMonth')} value={inr(cost.actualMonth)} sub={tr('tenantDetail.kpi.soFar', { amount: inr(cost.actualMtd) })} /> : <Tile key="aws" label={tr('tenantDetail.kpi.awsMonth')} value={inr(cost.awsMonth)} />,
      <Tile key="mg" label={tr('tenantDetail.kpi.marginMonth')} value={inr(cost.marginMonth)} />,
      <Tile key="w" label={tr('tenantDetail.kpi.wallet')} value={inr(row?.wallet_balance, 2)} />,
    ],
  }
  return <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">{tiles[section]}</div>
}
