import 'server-only'
import { buildWhere, type FilterQuery } from '@jeffi/list-filters'
import { cappedCount, withTimeout } from '@/lib/filters/run'
import { MASKED_IP_SQL, PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'
import { PLATFORM_AUDIT_COUNT_CAP, type PlatformAuditActorKind, type PlatformAuditSource } from '@/lib/filters/fields/platform-audit'
import { auditEventRef } from '@/lib/platform-audit/sources'
import { cleanAuditI18n, type AuditI18n } from '@/lib/admin/audit-summary'

// The controller's Audit page: one page of the platform timeline (masked IPs) and one event in full through its
// source adapter. Callers have already passed assertAuditAccess.

export const AUDIT_PAGE_SIZE = 50
const MAX_PAGE = 2000

export interface AuditRow {
  id: string
  source: PlatformAuditSource
  at: string
  actor_kind: PlatformAuditActorKind
  actor: string
  actor_email: string | null
  action: string
  entity_type: string
  entity_id: string | null
  tenant: string
  tenant_name: string | null
  summary: string
  /** The summary as a catalog key and params, when the row was written with one; the timeline words it in the reader's language. */
  i18n?: AuditI18n | null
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

/** The `i18n` of a row's metadata text, when it holds a well-formed one. */
function i18nOf(meta: string | null | undefined): AuditI18n | null {
  if (!meta) return null
  try {
    return cleanAuditI18n((JSON.parse(meta) as { i18n?: unknown } | null)?.i18n) ?? null
  } catch {
    return null
  }
}

/** Page `page` (1-based) of the timeline, newest first. */
export async function listPlatformAuditRows(q: FilterQuery, page: number): Promise<AuditRow[]> {
  const p = Math.min(MAX_PAGE, Math.max(1, Math.floor(page) || 1))
  const w = buildWhere(E, q, 1)
  const sql = `SELECT e.id, e.source, e.at, e.actor_kind, e.actor, e.actor_email, e.action, e.entity_type, e.entity_id, e.tenant,
      e.tenant_name, e.summary, e.fields, ${MASKED_IP_SQL()} AS ip_masked,
      CASE WHEN e.meta::text LIKE '%"i18n"%' THEN e.meta::text END AS meta_i18n
    FROM ${E.root} e ${w.where}
    ORDER BY e.at DESC, e.id DESC
    LIMIT ${AUDIT_PAGE_SIZE} OFFSET ${(p - 1) * AUDIT_PAGE_SIZE}`
  const rows = await withTimeout(E.db, '15s', c => c.query<Omit<AuditRow, 'at'> & { at: Date | string; meta_i18n?: string | null }>(sql, w.params).then(r => r.rows))
  return rows.map(({ meta_i18n, ...r }) => ({ ...r, i18n: i18nOf(meta_i18n), at: new Date(r.at).toISOString() }))
}

/** The first page with the matching count (capped: logs never count a whole table). */
export async function listPlatformAudit(q: FilterQuery): Promise<{ rows: AuditRow[]; total: number; capped: boolean }> {
  const [rows, count] = await Promise.all([listPlatformAuditRows(q, 1), cappedCount(E, q, PLATFORM_AUDIT_COUNT_CAP, {})])
  return { rows, total: count.count, capped: count.capped }
}

type DetailRow = { diff?: unknown; metadata: unknown; ip?: string | null; user_agent?: string | null }

const asObject = <T,>(v: unknown): T | null => (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? (v as T) : null)

/** One event in full: its diff, metadata and the request it came from (full IP). */
export async function getPlatformAuditEvent(id: string): Promise<AuditDetail | null> {
  const ref = auditEventRef(id)
  if (!ref) return null
  const row = await withTimeout(E.db, '5s', c => c.query<DetailRow>(ref.adapter.detail, ref.params).then(r => r.rows[0]))
  if (!row) return null
  return {
    id,
    source: ref.adapter.key as PlatformAuditSource,
    diff: asObject<AuditDiff>(row.diff),
    metadata: asObject<Record<string, unknown>>(row.metadata),
    ip: row.ip ?? null,
    user_agent: row.user_agent ?? null,
  }
}
