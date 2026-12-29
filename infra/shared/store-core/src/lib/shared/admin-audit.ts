import { query, requestActor } from '@/lib/shared/db'
import { getCurrentAuditController } from '@/lib/auth/audit-context'
import type { NextRequest } from 'next/server'
import type { AuditI18n } from '@/lib/admin/audit-summary'

export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'activate'
  | 'deactivate'
  | 'feature'
  | 'unfeature'
  | 'inventory_adjust'
  | 'price_change'
  | 'login'
  | 'logout'
  | 'permission_change'
  | 'export'
  | 'import'
  | 'send'
  | 'approve'
  | 'reject'
  | 'lock'
  | 'unlock'
  | 'handover'
  | 'takeover'
  | 'request_access'
  | 'request_approve'
  | 'request_decline'
  | 'request_cancel'
  | 'request_expire'
  | 'discard_override'

export type AuditEntity =
  | 'product'
  | 'brand'
  | 'category'
  | 'inventory'
  | 'coupon'
  | 'campaign'
  | 'mailer_template'
  | 'admin'
  | 'order'
  | 'quotation'
  | 'invoice'
  | 'customer'
  | 'system'

interface AuditParams {
  adminId: string | null
  action: AuditAction
  entityType: AuditEntity | string
  entityId?: string | null
  summary: string
  /** The summary as a catalog key and params: the audit log shows it in the reader's language, the stored English otherwise. */
  i18n?: AuditI18n
  diff?: Record<string, { from: unknown; to: unknown }> | null
  metadata?: Record<string, unknown>
  request?: NextRequest | null
}

export async function logAdminAudit(params: AuditParams): Promise<void> {
  // A controller member acting through an admin-API handler: their entry belongs in controller_audit_log.
  const controller = getCurrentAuditController()
  if (controller && (!params.adminId || params.adminId === controller.id)) {
    const { controllerAudit } = await import('@/lib/controller-auth/audit')
    return controllerAudit({
      actorId: controller.id,
      actorEmail: controller.email,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      summary: params.summary,
      metadata: { ...(params.metadata ?? {}), ...(params.i18n ? { i18n: params.i18n } : {}), ...(params.diff ? { diff: params.diff } : {}) },
      request: params.request ?? null,
    })
  }
  try {
    const ip =
      params.request?.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      params.request?.headers.get('x-real-ip') ||
      null
    const ua = params.request?.headers.get('user-agent') || null
    let actor: string | null = null
    if (!params.adminId) {
      try {
        actor = await requestActor()
      } catch {
        /* unknown source; still record the change */
      }
    }
    const metadata = { ...params.metadata, ...(params.i18n ? { i18n: params.i18n } : {}), ...(actor ? { actor } : {}) }
    await query(
      `INSERT INTO admin_audit_log
         (admin_id, action, entity_type, entity_id, summary, diff, metadata, ip_address, user_agent)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::inet, $9)`,
      [
        params.adminId,
        params.action,
        params.entityType,
        params.entityId ?? null,
        params.summary,
        params.diff ? JSON.stringify(params.diff) : null,
        JSON.stringify(metadata ?? {}),
        ip,
        ua,
      ]
    )
  } catch (err: any) {
    try {
      await query(`INSERT INTO _debug_log (source, payload) VALUES ($1, $2)`, [
        'logAdminAudit',
        JSON.stringify({
          action: params.action,
          entityType: params.entityType,
          entityId: params.entityId,
          msg: err?.message,
          code: err?.code,
        }),
      ])
    } catch {}
  }
}

export function diffOf<T extends Record<string, any>>(
  before: T | null,
  after: T | null,
  fields: (keyof T)[]
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {}
  if (!before || !after) return out
  for (const f of fields) {
    const a = before[f]
    const b = after[f]
    const aS = a === null || a === undefined ? null : typeof a === 'object' ? JSON.stringify(a) : a
    const bS = b === null || b === undefined ? null : typeof b === 'object' ? JSON.stringify(b) : b
    if (aS !== bS) out[String(f)] = { from: a ?? null, to: b ?? null }
  }
  return out
}
