// Who may be hard-deleted (purgeTenant). Pure, so client components can show/hide Delete with the same rule.

export const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'

// 'suspended' = a provisioning run that rolled back (or a store whose DB is gone).
const PURGEABLE_STATUSES = new Set(['terminated', 'rejected', 'suspended'])

const WORKSPACE_SERVICES = new Set(['messaging', 'documents'])

export interface PurgeCandidate {
  id: string
  status: string
  kind?: string | null
  service_types?: string[] | null
  rds_endpoint?: string | null
  ec2_instance_id?: string | null
}

/** Messaging and Documents only (pay per use): no store, Showcase, servers or database to deprovision first. */
export const isApiWorkspace = (t: Pick<PurgeCandidate, 'kind' | 'service_types'>) =>
  t.kind !== 'flagship' && !!t.service_types?.length && t.service_types.every(s => WORKSPACE_SERVICES.has(s))

/**
 * Why a tenant cannot be hard-deleted yet, or null when it can: a store once terminated, rejected or rolled back
 * (suspended), an API workspace in any state; either with no database and no servers left. `servers` = its live
 * servers, when the caller knows them.
 */
export function purgeBlocker(t: PurgeCandidate, servers = 0): string | null {
  if (t.id === PLATFORM_TENANT_ID) return 'The platform cannot be deleted'
  if (!isApiWorkspace(t) && !PURGEABLE_STATUSES.has(t.status)) return 'Only a terminated, rejected or rolled-back store can be deleted'
  if (t.rds_endpoint) return 'Its database still exists; deprovision it first'
  if (t.ec2_instance_id || servers > 0) return 'Its servers are still running; deprovision it first'
  return null
}
