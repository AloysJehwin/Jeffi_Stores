import { publish, subscribe } from '@/lib/shared/pubsub'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import type { TeamEvent } from './types'

// Redis is shared across tenants, so the tenant is part of the channel. Each admin has one channel; a message is
// published once per member. Realtime is best effort: clients catch up with an `after` cursor.

export const teamChannel = (tenantId: string | null, adminId: string) => `team:${tenantId || 'platform'}:u:${adminId}`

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
