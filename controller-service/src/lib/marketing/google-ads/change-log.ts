import { controlPlanePool } from '@/lib/tenant-registry'
import type { AdsChangeSink, AdsMutationError, ChangeActor, ChangeMeta } from '@/lib/google-ads/mutate'

// Writes to ecom's Google Ads account, logged in ecom_ads_change_log (the account has no ads_* mirror to refresh).

export type EcomChangeStatus = 'applied' | 'failed' | 'rejected' | 'validated'
/** A change as the store log takes it, plus actions only ecom has (conversion actions). */
export type EcomChangeMeta = Omit<ChangeMeta, 'action' | 'entityType'> & { action: string; entityType: string }

export interface EcomChangeRow {
  id: string
  createdAt: string
  actorEmail: string | null
  action: string
  entityType: string
  entityId: string | null
  summary: string
  status: EcomChangeStatus
  error: string | null
  googleRequestId: string | null
}

const uuid = (v: string | null | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null)

export async function logEcomChange(
  meta: EcomChangeMeta,
  actor: ChangeActor,
  status: EcomChangeStatus,
  result: unknown,
  error: AdsMutationError | null
): Promise<number | null> {
  try {
    await controlPlanePool().query(
      `INSERT INTO ecom_ads_change_log (controller_user_id, actor_email, action, entity_type, entity_id, summary, request, status, result, error, google_request_id)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10, $11)`,
      [
        uuid(actor.adminId),
        actor.email ?? null,
        meta.action,
        meta.entityType,
        meta.entityId ?? null,
        meta.summary.slice(0, 2000),
        meta.request ? JSON.stringify(meta.request) : null,
        status,
        result == null ? null : JSON.stringify(result),
        error ? error.message.slice(0, 2000) : null,
        error?.requestId ?? null,
      ]
    )
  } catch (e) {
    console.error('[ecom-ads] change log write failed', e)
  }
  return null
}

export const ecomChangeSink: AdsChangeSink = { log: logEcomChange, refresh: null }

export async function listEcomChanges(limit = 100): Promise<EcomChangeRow[]> {
  const r = await controlPlanePool().query(
    `SELECT id, created_at, actor_email, action, entity_type, entity_id, summary, status, error, google_request_id
       FROM ecom_ads_change_log ORDER BY created_at DESC LIMIT $1`,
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
    googleRequestId: x.google_request_id ?? null,
  }))
}
