import { query, queryMany } from '@/lib/shared/db'

// The controller's audit trail (controller_audit_log), keyed by the controller member who acted. Never admin_audit_log:
// its admin_id points at store admins. Writes never throw; a lost entry is logged.

export interface ControllerAuditEntry {
  actorId: string | null
  actorEmail?: string | null
  action: string
  entityType: string
  entityId?: string | null
  summary: string
  metadata?: Record<string, unknown>
  request?: Pick<Request, 'headers'> | null
}

export async function controllerAudit(e: ControllerAuditEntry): Promise<void> {
  try {
    const h = e.request?.headers
    const ip = h?.get('x-forwarded-for')?.split(',')[0]?.trim() || h?.get('x-real-ip') || null
    await query(
      `INSERT INTO controller_audit_log (actor_id, actor_email, action, entity_type, entity_id, summary, metadata, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)`,
      [e.actorId, e.actorEmail ?? null, e.action, e.entityType, e.entityId ?? null, e.summary.slice(0, 500), JSON.stringify(e.metadata ?? {}), ip, h?.get('user-agent') || null]
    )
  } catch (err) {
    console.error('[controller-audit] not recorded:', e.action, e.entityType, (err as Error)?.message)
  }
}

export interface ControllerAuditRow {
  id: string
  actor_id: string | null
  actor_email: string | null
  action: string
  entity_type: string
  entity_id: string | null
  summary: string
  metadata: Record<string, unknown>
  created_at: string
}

export async function listControllerAudit(f: { entityType?: string; entityId?: string; actorId?: string; limit?: number } = {}): Promise<ControllerAuditRow[]> {
  const where: string[] = []
  const args: unknown[] = []
  if (f.entityType) where.push(`entity_type = $${args.push(f.entityType)}`)
  if (f.entityId) where.push(`entity_id = $${args.push(f.entityId)}`)
  if (f.actorId) where.push(`actor_id = $${args.push(f.actorId)}`)
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200)
  return (
    (await queryMany<ControllerAuditRow>(
      `SELECT id::text, actor_id::text, actor_email, action, entity_type, entity_id, summary, metadata, created_at
         FROM controller_audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY created_at DESC LIMIT ${limit}`,
      args
    )) || []
  )
}
