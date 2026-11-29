import { escapeLike, type FieldKeys, type FieldSql, type FilterEntity } from '@jeffi/list-filters'
import { assertAuditAccess } from '@/lib/platform-audit/access'
import { PLATFORM_AUDIT_DEFAULT_DAYS, PLATFORM_AUDIT_FIELDS, PLATFORM_AUDIT_KEY, PLATFORM_AUDIT_SOURCES } from '../fields/platform-audit'

// controller.<root> › Audit: one timeline over the flagship's admin_audit_log (controller, ecom and store-admin
// actions; sign-in security events split out as their own source) and the platform events other tables already
// keep. Each branch maps its table onto the same columns; filters on e.* are pushed into every branch, and a
// source filter drops whole branches (their `source` is a constant). Control plane = the flagship DB.

type Key = FieldKeys<typeof PLATFORM_AUDIT_FIELDS>

const NIL = '00000000-0000-0000-0000-000000000000'
const PERSON = (u: string) => `NULLIF(btrim(concat_ws(' ', ${u}.first_name, ${u}.last_name)), '')`
const TENANT = (t: string, id: string) => `COALESCE(${t}.slug::text, CASE WHEN ${id} = '${NIL}' THEN 'platform' END, ${id})`
const TENANT_NAME = (t: string, id: string) => `COALESCE(${t}.display_name::text, CASE WHEN ${id} = '${NIL}' THEN 'Platform (flagship)' END)`
const DECISION = (c: string) => `(CASE ${c} WHEN 'approved' THEN 'approve' WHEN 'rejected' THEN 'reject' ELSE ${c} END)::text`
/** The admin behind a reviewer email (KYC and service decisions store the email). */
const REVIEWER = (email: string) =>
  `LEFT JOIN LATERAL (SELECT COALESCE(${PERSON('u')}, u.email::text) AS name FROM admins a JOIN users u ON u.id = a.user_id WHERE u.email = ${email} LIMIT 1) r ON true`

// Column order of every branch: id, source, at, actor_id, actor, actor_email, action, entity_type, entity_id,
// tenant_id, tenant, tenant_name, summary, meta (searched), fields (changed field names), ip.

const auditLog = (source: 'admin' | 'security') => `SELECT '${source}:' || l.id::text AS id, '${source}'::text AS source, l.created_at AS at,
    l.admin_id::text AS actor_id, COALESCE(${PERSON('u')}, u.email::text, NULLIF(l.metadata->>'actor', ''), 'System') AS actor,
    u.email::text AS actor_email, l.action::text AS action, l.entity_type::text AS entity_type, l.entity_id::text AS entity_id,
    tid.v AS tenant_id, ${TENANT('t', 'tid.v')} AS tenant, ${TENANT_NAME('t', 'tid.v')} AS tenant_name,
    l.summary::text AS summary, COALESCE(l.metadata, '{}'::jsonb)::text AS meta,
    CASE WHEN jsonb_typeof(l.diff) = 'object' THEN (SELECT string_agg(k, ', ' ORDER BY k) FROM jsonb_object_keys(l.diff) k) END AS fields,
    l.ip_address AS ip
  FROM admin_audit_log l
  LEFT JOIN admins a ON a.id = l.admin_id
  LEFT JOIN users u ON u.id = a.user_id
  CROSS JOIN LATERAL (SELECT COALESCE(NULLIF(l.metadata->>'tenantId', ''), NULLIF(l.metadata->>'tenant_id', ''),
    CASE WHEN l.entity_type = 'tenant' THEN l.entity_id END, '${NIL}') AS v) tid
  LEFT JOIN tenants t ON t.id::text = tid.v
  WHERE (l.metadata->>'kind') ${source === 'security' ? "= 'sign_in_security'" : "IS DISTINCT FROM 'sign_in_security'"}`

const provisioning = `SELECT 'provisioning:' || p.id::text, 'provisioning'::text, p.created_at, NULL::text, 'Provisioning'::text, NULL::text,
    ('step_' || p.status)::text, 'provisioning_job'::text, p.job_id::text, p.tenant_id::text,
    ${TENANT('t', 'p.tenant_id::text')}, ${TENANT_NAME('t', 'p.tenant_id::text')},
    (p.step || COALESCE(': ' || NULLIF(btrim(p.message), ''), ' (' || p.status || ')'))::text,
    jsonb_strip_nulls(jsonb_build_object('step', p.step, 'status', p.status, 'message', p.message, 'duration_ms', p.duration_ms, 'detail', p.detail))::text,
    NULL::text, NULL::inet
  FROM provisioning_step_events p LEFT JOIN tenants t ON t.id = p.tenant_id`

const wallet = `SELECT 'wallet:' || w.id::text, 'wallet'::text, w.occurred_at, NULL::text,
    (CASE WHEN w.entry_type = 'recharge' THEN 'Store owner' ELSE 'System' END)::text, NULL::text,
    w.entry_type::text, 'wallet'::text, COALESCE(w.order_ref, w.awb, w.external_ref)::text, w.tenant_id::text,
    ${TENANT('t', 'w.tenant_id::text')}, ${TENANT_NAME('t', 'w.tenant_id::text')},
    concat_ws(' · ', initcap(replace(COALESCE(w.category, w.entry_type), '_', ' ')),
      (CASE WHEN w.amount < 0 THEN '-₹' ELSE '+₹' END) || to_char(abs(w.amount), 'FM999999999990.00'), NULLIF(btrim(w.note), '')),
    jsonb_strip_nulls(jsonb_build_object('amount', w.amount, 'category', w.category, 'order_ref', w.order_ref, 'awb', w.awb,
      'external_ref', w.external_ref, 'note', w.note))::text,
    NULL::text, NULL::inet
  FROM wallet_ledger w LEFT JOIN tenants t ON t.id = w.tenant_id`

// tenant_kyc keeps only the latest decision per store.
const kyc = `SELECT 'kyc:' || k.id::text, 'kyc'::text, k.reviewed_at, NULL::text, COALESCE(r.name, k.reviewed_by::text, 'System'),
    k.reviewed_by::text, ${DECISION('k.status')}, 'kyc'::text, k.id::text, k.tenant_id::text,
    ${TENANT('t', 'k.tenant_id::text')}, ${TENANT_NAME('t', 'k.tenant_id::text')},
    ('KYC ' || k.status || COALESCE(' · ' || NULLIF(btrim(k.reviewer_note), ''), ''))::text,
    jsonb_strip_nulls(jsonb_build_object('status', k.status, 'note', k.reviewer_note, 'business_name', k.business_name))::text,
    NULL::text, NULL::inet
  FROM tenant_kyc k LEFT JOIN tenants t ON t.id = k.tenant_id ${REVIEWER('k.reviewed_by')}
  WHERE k.reviewed_at IS NOT NULL`

const service = `SELECT 'service:' || s.tenant_id::text || ':' || s.service, 'service'::text, s.reviewed_at, NULL::text,
    COALESCE(r.name, s.reviewed_by::text, 'System'), s.reviewed_by::text, ${DECISION('s.status')}, 'service_approval'::text,
    s.service::text, s.tenant_id::text, ${TENANT('t', 's.tenant_id::text')}, ${TENANT_NAME('t', 's.tenant_id::text')},
    (initcap(s.service) || ' access ' || s.status || COALESCE(' · ' || NULLIF(btrim(s.note), ''), ''))::text,
    jsonb_strip_nulls(jsonb_build_object('service', s.service, 'status', s.status, 'note', s.note, 'requested_at', s.requested_at))::text,
    NULL::text, NULL::inet
  FROM tenant_service_approvals s LEFT JOIN tenants t ON t.id = s.tenant_id ${REVIEWER('s.reviewed_by')}
  WHERE s.reviewed_at IS NOT NULL`

/** A new source is one more branch here (same columns) plus its label in PLATFORM_AUDIT_SOURCES. */
export const PLATFORM_AUDIT_BRANCHES: Record<keyof typeof PLATFORM_AUDIT_SOURCES, string> = {
  admin: auditLog('admin'),
  security: auditLog('security'),
  provisioning,
  wallet,
  kyc,
  service,
}

export const PLATFORM_AUDIT_ROOT = `(${Object.values(PLATFORM_AUDIT_BRANCHES)
  .map(b => `(${b})`)
  .join('\n  UNION ALL\n  ')})`

/** "203.0.113.x.x"-style: the first two IPv4 octets or three IPv6 groups; the full address only in a detail view. */
export const MASKED_IP_SQL = (col = 'e.ip') => `CASE WHEN ${col} IS NULL THEN NULL
    WHEN host(${col}) ~ '^(::ffff:)?[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$' THEN regexp_replace(host(${col}), '^(::ffff:)?([0-9]+\\.[0-9]+)\\..*$', '\\2.x.x')
    ELSE regexp_replace(host(${col}), '^((?:[0-9a-f]*:){1,3}).*$', '\\1x') END`

const IST = (col: string) => `to_char(${col} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')`
const SOURCE_LABEL = `CASE e.source ${Object.entries(PLATFORM_AUDIT_SOURCES)
  .map(([k, v]) => `WHEN '${k}' THEN '${v}'`)
  .join(' ')} ELSE e.source END`

const SQL: Record<Key, FieldSql> = {
  source: { kind: 'enum', expr: 'e.source' },
  created: { kind: 'date', expr: 'e.at' },
  action: { kind: 'values', expr: 'e.action' },
  entity_type: { kind: 'values', expr: 'e.entity_type' },
  entity_id: { kind: 'text', expr: 'e.entity_id', match: 'prefix' },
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
      { key: 'source', label: 'Source', sql: SOURCE_LABEL },
      { key: 'actor', label: 'Actor', sql: 'e.actor' },
      { key: 'actor_email', label: 'Actor email', sql: 'e.actor_email' },
      { key: 'action', label: 'Action', sql: 'e.action' },
      { key: 'entity_type', label: 'Record type', sql: 'e.entity_type' },
      { key: 'entity_id', label: 'Record ID', sql: 'e.entity_id' },
      { key: 'store', label: 'Store', sql: 'e.tenant' },
      { key: 'summary', label: 'Summary', sql: 'e.summary' },
      { key: 'fields', label: 'Changed fields', sql: 'e.fields' },
      { key: 'ip_masked', label: 'IP (masked)', sql: MASKED_IP_SQL() },
      { key: 'ip', label: 'IP address', sql: 'host(e.ip)' },
    ],
    keyset: ['e.at', 'e.id'],
    cap: 100_000,
  },
}
