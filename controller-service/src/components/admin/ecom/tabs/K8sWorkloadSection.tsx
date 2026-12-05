import { useTranslations } from 'next-intl'
import type { TenantDetailData, InfraDetail } from '@controller/lib/ecom/detail'
import { Field, FieldGrid, Section, Mono } from '../EcomUI'
import { tenantNamespace } from '@/lib/provisioning/tiers'
import { legacySpecFor } from '@/lib/compute/legacy'
import { POD_RESOURCES } from '@/lib/compute/presets'
import { Deployments } from '../detail/RunningNow'
import { PodsTable } from '../detail/FleetTables'
import ComputeRetryButton from './ComputeRetryButton'
import { known, type Translate } from './tabs-text'

// i18n-keys: controller.console.tenantTabs.workloads.*

const CONSOLE = 'https://k8s.jeffistores.in'

const stepOf = (t: Translate, p: Record<string, any> | null) =>
  p?.move
    ? t('tenantTabs.workloads.movingDatabase', { step: String(p.move.step) })
    : p?.gen != null
      ? t('tenantTabs.workloads.newServers')
      : p?.dbClass
        ? t('tenantTabs.workloads.dbSize')
        : p?.dbOnline
          ? t('tenantTabs.workloads.dbStorage')
          : null

// What the store runs on k3s: its namespace, the compute change in flight, each Deployment and the pods
// (read straight from the API server, so it reflects the cluster even when the job JSON is stale).
export default function K8sWorkloadSection({ d, infra, pendingPlan, planError }: { d: TenantDetailData; infra: InfraDetail; pendingPlan?: string | null; planError?: string | null }) {
  const tr = useTranslations('controller.console')
  const { t } = d
  const { compute: row, workload: status } = infra
  const step = row ? stepOf(tr, row.progress) : null
  const spec = infra.spec ?? legacySpecFor(t.plan)
  const ctrl = POD_RESOURCES.storefront[spec.services.storefront.size]
  const ns = tenantNamespace(t.slug)
  const links = (
    <div className="flex gap-3 text-xs">
      <a className="underline" href={`${CONSOLE}/headlamp/c/main/namespaces/${ns}`} target="_blank" rel="noreferrer">
        Headlamp
      </a>
      <a className="underline" href={`${CONSOLE}/`} target="_blank" rel="noreferrer">
        Coroot
      </a>
    </div>
  )

  return (
    <Section title={tr('tenantTabs.workloads.title')} action={links}>
      <FieldGrid>
        <Field label={tr('tenantTabs.workloads.namespace')} value={<Mono>{ns}</Mono>} />
        <Field
          label={tr('tenantTabs.workloads.placement')}
          value={
            spec.node.placement !== 'dedicated'
              ? tr('tenantTabs.workloads.sharedPool')
              : spec.node.count > 1
                ? tr('tenantTabs.workloads.ownMany', { count: String(spec.node.count), type: String(spec.node.type) })
                : tr('tenantTabs.workloads.own', { type: String(spec.node.type) })
          }
        />
        <Field label={tr('tenantTabs.workloads.podSize')} value={`${ctrl.requests.cpu} / ${ctrl.limits.memory}`} />
        <Field
          label={tr('tenantTabs.workloads.replicas')}
          value={status ? tr('tenantTabs.workloads.replicasReady', { ready: String(status.ready), desired: String(status.desired) }) : status === null ? tr('tenantTabs.workloads.notDeployed') : tr('tenantTabs.workloads.unreachable')}
        />
        <Field
          wide
          label={tr('tenantTabs.workloads.compute')}
          value={
            !row ? (
              tr('tenantTabs.workloads.noCompute')
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <span className={row.status === 'failed' ? 'text-red-600 dark:text-red-400 break-words' : 'break-words'}>
                  <span className="capitalize">{known(tr, 'tenantTabs.workloads.computeStatus', row.status) ?? row.status}</span>
                  {step ? ` (${step})` : ''}
                  {row.last_error ? `: ${row.last_error}` : ''}
                </span>
                {row.status === 'failed' && <ComputeRetryButton tenantId={t.id} />}
              </span>
            )
          }
        />
        <Field wide label={tr('tenantTabs.workloads.image')} value={status?.image ? <Mono>{status.image.split('/').pop()}</Mono> : '—'} />
        {(pendingPlan || planError) && (
          <Field
            wide
            label={tr('tenantTabs.workloads.planChange')}
            value={
              <span className={planError ? 'text-red-600 dark:text-red-400' : undefined}>
                {planError ? tr(pendingPlan ? 'tenantTabs.workloads.notAppliedRetrying' : 'tenantTabs.workloads.notApplied', { error: planError }) : tr('tenantTabs.workloads.applying', { plan: String(pendingPlan) })}
              </span>
            }
          />
        )}
      </FieldGrid>

      <div className="mt-4 space-y-4 min-w-0">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">{tr('tenantTabs.workloads.deployments')}</h3>
          {d.fleetKnown ? <Deployments d={d} /> : <p className="text-sm text-foreground-muted">{tr('tenantTabs.infrastructure.fleetUnknown')}</p>}
        </div>
        {status && status.pods.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-2">{tr('tenantTabs.workloads.pods')}</h3>
            <PodsTable pods={status.pods} />
          </div>
        )}
      </div>
    </Section>
  )
}
