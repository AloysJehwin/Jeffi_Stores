import { escapeLike, type FieldKeys, type FieldSql, type FilterEntity } from '@jeffi/list-filters'
import { assertAuditAccess } from '@/lib/platform-audit/access'
import { enabledAuditAdapters } from '@/lib/platform-audit/sources'
import { PLATFORM_AUDIT_ACTOR_KINDS, PLATFORM_AUDIT_DEFAULT_DAYS, PLATFORM_AUDIT_FIELDS, PLATFORM_AUDIT_KEY, PLATFORM_AUDIT_SOURCES } from '../fields/platform-audit'

// controller.<root> › Audit: one timeline, the UNION ALL of the source adapters (lib/platform-audit/sources.ts).
// Filters on e.* are pushed into every branch, and a source filter drops whole branches (their `source` is a
// constant). Control plane = the flagship DB.

type Key = FieldKeys<typeof PLATFORM_AUDIT_FIELDS>

export const PLATFORM_AUDIT_ROOT = `(${enabledAuditAdapters()
  .map(a => `(${a.list})`)
  .join('\n  UNION ALL\n  ')})`

/** "203.0.x.x" / "2001:db8:85a3:x": two IPv4 octets or three IPv6 groups; the full address only in a detail view. */
export const MASKED_IP_SQL = (col = 'e.ip') => `CASE WHEN ${col} IS NULL THEN NULL
    WHEN ${col} ~ '^(::ffff:)?[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$' THEN regexp_replace(${col}, '^(::ffff:)?([0-9]+\\.[0-9]+)\\..*$', '\\2.x.x')
    ELSE regexp_replace(${col}, '^((?:[0-9a-fA-F]*:){1,3}).*$', '\\1x') END`

const IST = (col: string) => `to_char(${col} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')`
const LABEL = (col: string, m: Record<string, string>) =>
  `CASE ${col} ${Object.entries(m)
    .map(([k, v]) => `WHEN '${k}' THEN '${v}'`)
    .join(' ')} ELSE ${col} END`

const SQL: Record<Key, FieldSql> = {
  source: { kind: 'enum', expr: 'e.source' },
  created: { kind: 'date', expr: 'e.at' },
  action: { kind: 'values', expr: 'e.action' },
  entity_type: { kind: 'values', expr: 'e.entity_type' },
  entity_id: { kind: 'text', expr: 'e.entity_id', match: 'prefix' },
  actor_kind: { kind: 'enum', expr: 'e.actor_kind' },
  actor: { kind: 'values', expr: 'e.actor' },
  tenant: { kind: 'values', expr: 'e.tenant' },
}

export const PLATFORM_AUDIT_ENTITY: FilterEntity<Key> = {
  key: PLATFORM_AUDIT_KEY,
  scope: 'audit:read',
  exportScope: 'audit:read',
  noun: 'Events',
  db: 'control',
  root: PLATFORM_AUDIT_ROOT,
  alias: 'e',
  pk: 'id',
  fields: PLATFORM_AUDIT_FIELDS,
  sql: SQL,
  period: 'created',
  search: {
    build: (s, idx) => ({
      clause: `(e.summary ILIKE $${idx} OR e.meta ILIKE $${idx} OR e.entity_id ILIKE $${idx})`,
      params: [`%${escapeLike(s)}%`],
      nextIdx: idx + 1,
    }),
  },
  defaultWindowDays: PLATFORM_AUDIT_DEFAULT_DAYS,
  // Every runner (value help, counts, export) loads this first: the shared /api/admin routes serve it on any host.
  context: async () => {
    await assertAuditAccess()
    return {}
  },
  export: {
    columns: [
      { key: 'date', label: 'Date', sql: IST('e.at') },
      { key: 'source', label: 'Source', sql: LABEL('e.source', PLATFORM_AUDIT_SOURCES) },
      { key: 'actor_kind', label: 'Actor type', sql: LABEL('e.actor_kind', PLATFORM_AUDIT_ACTOR_KINDS) },
      { key: 'actor', label: 'Actor', sql: 'e.actor' },
      { key: 'actor_email', label: 'Actor email', sql: 'e.actor_email' },
      { key: 'action', label: 'Action', sql: 'e.action' },
      { key: 'entity_type', label: 'Record type', sql: 'e.entity_type' },
      { key: 'entity_id', label: 'Record ID', sql: 'e.entity_id' },
      { key: 'store', label: 'Store', sql: 'e.tenant' },
      { key: 'summary', label: 'Summary', sql: 'e.summary' },
      { key: 'fields', label: 'Changed fields', sql: 'e.fields' },
      { key: 'ip_masked', label: 'IP (masked)', sql: MASKED_IP_SQL() },
      { key: 'ip', label: 'IP address', sql: 'e.ip' },
    ],
    keyset: ['e.at', 'e.id'],
    cap: 100_000,
  },
}
