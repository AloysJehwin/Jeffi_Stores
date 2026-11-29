import 'server-only'
import { buildWhere, type FilterQuery } from '@jeffi/list-filters'
import { cappedCount, withTimeout } from '@/lib/filters/run'
import { MASKED_IP_SQL, PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'
import { PLATFORM_AUDIT_COUNT_CAP, PLATFORM_AUDIT_SOURCES, type PlatformAuditSource } from '@/lib/filters/fields/platform-audit'

// The controller's Audit page: one page of the platform timeline (masked IPs) and one event in full. Callers have
// already passed assertAuditAccess.

export const AUDIT_PAGE_SIZE = 50
const MAX_PAGE = 2000

export interface AuditRow {
  id: string
  source: PlatformAuditSource
  at: string
  actor: string
  actor_email: string | null
  action: string
  entity_type: string
  entity_id: string | null
  tenant: string
  tenant_name: string | null
  summary: string
  /** Changed field names, comma-separated (admin actions with a diff). */
  fields: string | null
  ip_masked: string | null
}

export type AuditDiff = Record<string, { from: unknown; to: unknown; fromLabel?: string; toLabel?: string }>

export interface AuditDetail {
  id: string
  source: PlatformAuditSource
  diff: AuditDiff | null
  metadata: Record<string, unknown> | null
  ip: string | null
  user_agent: string | null
}

const E = PLATFORM_AUDIT_ENTITY
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Page `page` (1-based) of the timeline, newest first. */
export async function listPlatformAuditRows(q: FilterQuery, page: number): Promise<AuditRow[]> {
  const p = Math.min(MAX_PAGE, Math.max(1, Math.floor(page) || 1))
  const w = buildWhere(E, q, 1)
  const sql = `SELECT e.id, e.source, e.at, e.actor, e.actor_email, e.action, e.entity_type, e.entity_id, e.tenant, e.tenant_name,
      e.summary, e.fields, ${MASKED_IP_SQL()} AS ip_masked
    FROM ${E.root} e ${w.where}
    ORDER BY e.at DESC, e.id DESC
    LIMIT ${AUDIT_PAGE_SIZE} OFFSET ${(p - 1) * AUDIT_PAGE_SIZE}`
  const rows = await withTimeout(E.db, '15s', c => c.query<AuditRow & { at: Date | string }>(sql, w.params).then(r => r.rows))
  return rows.map(r => ({ ...r, at: new Date(r.at).toISOString() }))
}

/** The first page with the matching count (capped: logs never count a whole table). */
export async function listPlatformAudit(q: FilterQuery): Promise<{ rows: AuditRow[]; total: number; capped: boolean }> {
  const [rows, count] = await Promise.all([listPlatformAuditRows(q, 1), cappedCount(E, q, PLATFORM_AUDIT_COUNT_CAP, {})])
  return { rows, total: count.count, capped: count.capped }
}

type DetailRow = { diff?: unknown; metadata: unknown; ip?: string | null; user_agent?: string | null }

const DETAIL_SQL: Record<PlatformAuditSource, string> = {
  admin: `SELECT diff, metadata, host(ip_address) AS ip, user_agent FROM admin_audit_log WHERE id = $1::uuid`,
  security: `SELECT diff, metadata, host(ip_address) AS ip, user_agent FROM admin_audit_log WHERE id = $1::uuid`,
  provisioning: `SELECT jsonb_strip_nulls(jsonb_build_object('job', job_id, 'step', step, 'status', status, 'message', message,
      'duration_ms', duration_ms, 'started_at', started_at, 'detail', detail)) AS metadata
    FROM provisioning_step_events WHERE id = $1::uuid`,
  wallet: `SELECT jsonb_strip_nulls(jsonb_build_object('entry_type', entry_type, 'category', category, 'amount', amount,
      'order_ref', order_ref, 'awb', awb, 'external_ref', external_ref, 'note', note)) AS metadata
    FROM wallet_ledger WHERE id = $1::uuid`,
  // The decision only: tax ids, addresses and phone numbers stay on the KYC page.
  kyc: `SELECT jsonb_strip_nulls(jsonb_build_object('status', status, 'reviewer_note', reviewer_note, 'reviewed_by', reviewed_by,
      'reviewed_at', reviewed_at, 'business_name', business_name, 'entity_type', entity_type, 'gst_registered', gst_registered)) AS metadata
    FROM tenant_kyc WHERE id = $1::uuid`,
  service: `SELECT jsonb_strip_nulls(jsonb_build_object('service', service, 'status', status, 'note', note, 'requested_at', requested_at,
      'reviewed_at', reviewed_at, 'reviewed_by', reviewed_by)) AS metadata
    FROM tenant_service_approvals WHERE tenant_id = $1::uuid AND service = $2`,
}

/** Splits an event id (`<source>:<key>`) into its source and query params; null when it is not one of ours. */
export function parseAuditId(id: string): { source: PlatformAuditSource; params: string[] } | null {
  const i = id.indexOf(':')
  if (i < 1) return null
  const source = id.slice(0, i)
  if (!Object.hasOwn(PLATFORM_AUDIT_SOURCES, source)) return null
  const key = id.slice(i + 1)
  if (source === 'service') {
    const j = key.indexOf(':')
    const tenant = key.slice(0, j)
    const service = key.slice(j + 1)
    return j > 0 && UUID.test(tenant) && /^[a-z_]{1,32}$/.test(service) ? { source: 'service', params: [tenant, service] } : null
  }
  return UUID.test(key) ? { source: source as PlatformAuditSource, params: [key] } : null
}

const asObject = <T,>(v: unknown): T | null => (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? (v as T) : null)

/** One event in full: its diff, metadata and the request it came from (full IP). */
export async function getPlatformAuditEvent(id: string): Promise<AuditDetail | null> {
  const ref = parseAuditId(id)
  if (!ref) return null
  const row = await withTimeout(E.db, '5s', c => c.query<DetailRow>(DETAIL_SQL[ref.source], ref.params).then(r => r.rows[0]))
  if (!row) return null
  return {
    id,
    source: ref.source,
    diff: asObject<AuditDiff>(row.diff),
    metadata: asObject<Record<string, unknown>>(row.metadata),
    ip: row.ip ?? null,
    user_agent: row.user_agent ?? null,
  }
}
