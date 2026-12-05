import type { ComputeSpec } from '@/lib/compute/spec'
import type { Translate } from '@controller/components/controller/infrastructure/format'

// Without a translator these answer in English. i18n-keys: controller.console.tenantDetail.labels.*
const say = (tr: Translate | undefined, key: string, english: string) => (tr ? tr(`tenantDetail.labels.${key}`) : english)

/** "Messaging + Documents" for a workspace's API services. */
export const apiServices = (t: { service_types?: string[] | null }, tr?: Translate) =>
  (t.service_types ?? []).filter(s => s !== 'store').map(s => (s === 'messaging' ? say(tr, 'messaging', 'Messaging') : say(tr, 'documents', 'Documents'))).join(' + ') || say(tr, 'noServices', 'no services')

export type DetailSection = 'store' | 'instance' | 'status' | 'billing'

type InfraFields = { status: string; instance_state: string; rds_endpoint: string | null; ec2_target: string | null; ec2_instance_id?: string | null; kind?: string }

/** It has a database, a server or a serving address: a build got that far and was not rolled back. Jeffi Stores is deployed by the release pipeline, not a build row. */
export const isDeployed = (t: Pick<InfraFields, 'rds_endpoint' | 'ec2_target' | 'ec2_instance_id' | 'kind'>) => !!(t.rds_endpoint || t.ec2_target || t.ec2_instance_id || t.kind === 'flagship')

/** Why the provisioning, teardown, DNS and compute controls are disabled for Jeffi Stores (the API refuses them too, 409). */
export const PIPELINE_REASON = 'Deployed by the release pipeline'

/**
 * The instance as it stands. tenants.instance_state starts as 'running' before anything exists, so it only counts
 * once the store is deployed.
 */
export function instanceStateLabel(t: InfraFields, job: { status: string } | null, tr?: Translate): string {
  if (t.status === 'terminated') return say(tr, 'removed', 'Removed')
  if (job?.status === 'pending' || job?.status === 'running') return say(tr, 'beingBuilt', 'Being built')
  if (job?.status === 'failed' && t.status !== 'active') return isDeployed(t) ? say(tr, 'buildFailed', 'Build failed') : say(tr, 'notDeployedBuildFailed', 'Not deployed (build failed)')
  if (!isDeployed(t)) return say(tr, 'notDeployed', 'Not deployed yet')
  // i18n-keys: controller.console.tenantDetail.instanceState.*
  const key = `tenantDetail.instanceState.${t.instance_state}`
  if (tr?.has(key)) return tr(key)
  return t.instance_state.charAt(0).toUpperCase() + t.instance_state.slice(1).replace(/_/g, ' ')
}

/** Where the spec puts the store: "Own server · t4g.medium", "Own servers · t4g.large × 2" or "Shared pool". */
export function placementLabel(spec: Pick<ComputeSpec, 'node'> | null | undefined, tr?: Translate): string {
  if (!spec) return '—'
  const { placement, type, count } = spec.node
  if (placement === 'pool') return say(tr, 'sharedPool', 'Shared pool')
  if (tr) {
    if (!type) return tr(count > 1 ? 'tenantDetail.labels.ownServers' : 'tenantDetail.labels.ownServer')
    return count > 1 ? tr('tenantDetail.labels.ownServersType', { type, count }) : tr('tenantDetail.labels.ownServerType', { type })
  }
  return `Own server${count > 1 ? 's' : ''}${type ? ` · ${type}${count > 1 ? ` × ${count}` : ''}` : ''}`
}

/** Where a store with nothing running will run: "Planned: own server · t4g.medium"; null for a removed one or no spec. */
export const plannedPlacement = (t: Pick<InfraFields, 'status'>, spec: Pick<ComputeSpec, 'node'> | null | undefined, tr?: Translate) => {
  if (t.status === 'terminated' || !spec) return null
  const placement = placementLabel(spec, tr).toLowerCase()
  return tr ? tr('tenantDetail.labels.planned', { placement }) : `Planned: ${placement}`
}

/** "Not deployed yet. Planned: own server · t4g.medium." */
export function notDeployedNote(t: InfraFields, job: { status: string } | null, spec: Pick<ComputeSpec, 'node'> | null | undefined, tr?: Translate): string {
  const planned = plannedPlacement(t, spec, tr)
  const state = instanceStateLabel(t, job, tr)
  if (tr) return planned ? tr('tenantDetail.labels.noteWithPlan', { state, planned }) : tr('tenantDetail.labels.note', { state })
  return `${state}.${planned ? ` ${planned}.` : ''}`
}
