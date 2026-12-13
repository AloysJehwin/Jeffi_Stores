import { publish, subscribe } from '@/lib/shared/pubsub'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import type { TeamScope } from './scope'
import type { TeamEvent } from './types'

// Redis is shared across tenants, so the realm (the tenant for a store) is part of the channel. Each member has one
// channel; a message is published once per member. Realtime is best effort: clients catch up with an `after` cursor.

export const realmChannel = (realm: string, memberId: string) => `${realm}:u:${memberId}`
export const teamChannel = (tenantId: string | null, adminId: string) => realmChannel(`team:${tenantId || 'platform'}`, adminId)

/** Publishes to each member in the scope's realm (`realm` skips the lookup when the caller already has it). */
export async function publishScoped(scope: TeamScope, memberIds: string[], event: TeamEvent, realm?: string): Promise<void> {
  try {
    const r = realm ?? (await scope.realm())
    await Promise.all([...new Set(memberIds)].map(id => publish(realmChannel(r, id), event)))
  } catch {
    /* best effort */
  }
}

export async function publishTeamEvent(adminIds: string[], event: TeamEvent, tenantId?: string | null): Promise<void> {
  try {
    const tid = tenantId !== undefined ? tenantId : await resolveTenantId().catch(() => null)
    await Promise.all([...new Set(adminIds)].map(id => publish(teamChannel(tid, id), event)))
  } catch {
    /* best effort */
  }
}

export function subscribeTeamEvents(tenantId: string | null, adminId: string, fn: (e: TeamEvent) => void): () => void {
  return subscribe<TeamEvent>(teamChannel(tenantId, adminId), fn)
}

/** One member's stream in an arbitrary scope's realm. */
export async function subscribeScoped(scope: TeamScope, memberId: string, fn: (e: TeamEvent) => void): Promise<() => void> {
  return subscribe<TeamEvent>(realmChannel(await scope.realm(), memberId), fn)
}
