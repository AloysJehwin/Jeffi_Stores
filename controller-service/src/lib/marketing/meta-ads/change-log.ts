import { controlPlanePool } from '@/lib/tenant-registry'

// Ecom's Meta Ads changes, as logged by lib/meta-ads/owner (metaChangeRunner) in ecom_meta_ads_change_log.

export type EcomMetaChangeStatus = 'applied' | 'failed' | 'rejected' | 'validated'

export interface EcomMetaChangeRow {
  id: string
  createdAt: string
  actorEmail: string | null
  action: string
  entityType: string
  entityId: string | null
  summary: string
  status: EcomMetaChangeStatus
  error: string | null
  fbtraceId: string | null
}

export async function listEcomMetaChanges(limit = 100): Promise<EcomMetaChangeRow[]> {
  const r = await controlPlanePool().query(
    `SELECT id, created_at, actor_email, action, entity_type, entity_id, summary, status, error, fbtrace_id
       FROM ecom_meta_ads_change_log ORDER BY created_at DESC LIMIT $1`,
    [Math.max(1, Math.min(500, Math.floor(limit)))]
  )
  return r.rows.map((x: any) => ({
    id: String(x.id),
    createdAt: new Date(x.created_at).toISOString(),
    actorEmail: x.actor_email ?? null,
    action: x.action,
    entityType: x.entity_type,
    entityId: x.entity_id ?? null,
    summary: x.summary,
    status: x.status,
    error: x.error ?? null,
    fbtraceId: x.fbtrace_id ?? null,
  }))
}
