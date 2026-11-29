// The platform audit trail's sources: one adapter per table. Each maps its table onto AUDIT_COLUMNS (list) and loads
// one event in full (detail). The timeline is the UNION ALL of the enabled adapters (filters/entities/platform-audit).
// To add a source: an adapter here, its label in PLATFORM_AUDIT_SOURCES (filters/fields/platform-audit.ts).

const NIL = '00000000-0000-0000-0000-000000000000'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Every adapter's `list` returns these columns, in this order. `ip` is text; `meta` is searched; `fields` lists changed fields. */
export const AUDIT_COLUMNS = ['id', 'source', 'at', 'actor_kind', 'actor_id', 'actor', 'actor_email', 'action', 'entity_type', 'entity_id', 'tenant_id', 'tenant', 'tenant_name', 'summary', 'meta', 'fields', 'ip'] as const

export interface AuditSourceAdapter {
  key: string
  label: string
  /** false: written against a table this branch doesn't have yet, so it stays out of the timeline. */
  enabled: boolean
  /** SELECT returning AUDIT_COLUMNS in order; ids are `<key>:<row key>`. */
  list: string
  /** One event by the params parseKey returns: `metadata` jsonb, optional `diff` jsonb, `ip` and `user_agent` text. */
  detail: string
  /** The row key after `<key>:` as query params; null when it is not one of ours. Default: one uuid. */
  parseKey?: (key: string) => string[] | null
}

const PERSON = (u: string) => `NULLIF(btrim(concat_ws(' ', ${u}.first_name, ${u}.last_name)), '')`
const TENANT = (t: string, id: string) => `COALESCE(${t}.slug::text, CASE WHEN ${id} = '${NIL}' THEN 'platform' END, ${id})`
const TENANT_NAME = (t: string, id: string) => `COALESCE(${t}.display_name::text, CASE WHEN ${id} = '${NIL}' THEN 'Platform (flagship)' END)`
const DECISION = (c: string) => `(CASE ${c} WHEN 'approved' THEN 'approve' WHEN 'rejected' THEN 'reject' ELSE ${c} END)::text`
/** The store: metadata.tenantId (or tenant_id), else the record when it is a tenant, else the flagship. */
const TENANT_OF = (alias: string) => `CROSS JOIN LATERAL (SELECT COALESCE(NULLIF(${alias}.metadata->>'tenantId', ''), NULLIF(${alias}.metadata->>'tenant_id', ''),
    CASE WHEN ${alias}.entity_type = 'tenant' THEN ${alias}.entity_id END, '${NIL}') AS v) tid
  LEFT JOIN tenants t ON t.id::text = tid.v`
/** The store admin behind a reviewer email (KYC and service decisions store the email). Decisions are store-admin
 *  actions until the controller identity lands; then check controller_users first and label those 'controller'. */
const REVIEWER = (email: string) =>
  `LEFT JOIN LATERAL (SELECT COALESCE(${PERSON('u')}, u.email::text) AS name FROM admins a JOIN users u ON u.id = a.user_id WHERE u.email = ${email} LIMIT 1) r ON true`
const REVIEWER_KIND = (email: string) => `(CASE WHEN ${email} IS NULL THEN 'system' ELSE 'store_admin' END)::text`

const adminLog = (source: 'admin' | 'security'): AuditSourceAdapter => ({
  key: source,
  label: source === 'admin' ? 'Admin actions' : 'Sign-in security',
  enabled: true,
  list: `SELECT '${source}:' || l.id::text AS id, '${source}'::text AS source, l.created_at AS at,
    (CASE WHEN l.admin_id IS NULL THEN 'system' ELSE 'store_admin' END)::text AS actor_kind,
    l.admin_id::text AS actor_id, COALESCE(${PERSON('u')}, u.email::text, NULLIF(l.metadata->>'actor', ''), 'System') AS actor,
    u.email::text AS actor_email, l.action::text AS action, l.entity_type::text AS entity_type, l.entity_id::text AS entity_id,
    tid.v AS tenant_id, ${TENANT('t', 'tid.v')} AS tenant, ${TENANT_NAME('t', 'tid.v')} AS tenant_name,
    l.summary::text AS summary, COALESCE(l.metadata, '{}'::jsonb)::text AS meta,
    CASE WHEN jsonb_typeof(l.diff) = 'object' THEN (SELECT string_agg(k, ', ' ORDER BY k) FROM jsonb_object_keys(l.diff) k) END AS fields,
    host(l.ip_address) AS ip
  FROM admin_audit_log l
  LEFT JOIN admins a ON a.id = l.admin_id
  LEFT JOIN users u ON u.id = a.user_id
  ${TENANT_OF('l')}
  WHERE (l.metadata->>'kind') ${source === 'security' ? "= 'sign_in_security'" : "IS DISTINCT FROM 'sign_in_security'"}`,
  detail: `SELECT diff, metadata, host(ip_address) AS ip, user_agent FROM admin_audit_log WHERE id = $1::uuid`,
})

const provisioning: AuditSourceAdapter = {
  key: 'provisioning',
  label: 'Provisioning',
  enabled: true,
  list: `SELECT 'provisioning:' || p.id::text, 'provisioning'::text, p.created_at, 'system'::text, NULL::text, 'Provisioning'::text, NULL::text,
    ('step_' || p.status)::text, 'provisioning_job'::text, p.job_id::text, p.tenant_id::text,
    ${TENANT('t', 'p.tenant_id::text')}, ${TENANT_NAME('t', 'p.tenant_id::text')},
    (p.step || COALESCE(': ' || NULLIF(btrim(p.message), ''), ' (' || p.status || ')'))::text,
    jsonb_strip_nulls(jsonb_build_object('step', p.step, 'status', p.status, 'message', p.message, 'duration_ms', p.duration_ms, 'detail', p.detail))::text,
    NULL::text, NULL::text
  FROM provisioning_step_events p LEFT JOIN tenants t ON t.id = p.tenant_id`,
  detail: `SELECT jsonb_strip_nulls(jsonb_build_object('job', job_id, 'step', step, 'status', status, 'message', message,
      'duration_ms', duration_ms, 'started_at', started_at, 'detail', detail)) AS metadata
    FROM provisioning_step_events WHERE id = $1::uuid`,
}

// A recharge is the store owner's payment; debits and adjustments are the platform's own.
const wallet: AuditSourceAdapter = {
  key: 'wallet',
  label: 'Wallet ledger',
  enabled: true,
  list: `SELECT 'wallet:' || w.id::text, 'wallet'::text, w.occurred_at,
    (CASE WHEN w.entry_type = 'recharge' THEN 'owner' ELSE 'system' END)::text, NULL::text,
    (CASE WHEN w.entry_type = 'recharge' THEN 'Store owner' ELSE 'System' END)::text, NULL::text,
    w.entry_type::text, 'wallet'::text, COALESCE(w.order_ref, w.awb, w.external_ref)::text, w.tenant_id::text,
    ${TENANT('t', 'w.tenant_id::text')}, ${TENANT_NAME('t', 'w.tenant_id::text')},
    concat_ws(' · ', initcap(replace(COALESCE(w.category, w.entry_type), '_', ' ')),
      (CASE WHEN w.amount < 0 THEN '-₹' ELSE '+₹' END) || to_char(abs(w.amount), 'FM999999999990.00'), NULLIF(btrim(w.note), '')),
    jsonb_strip_nulls(jsonb_build_object('amount', w.amount, 'category', w.category, 'order_ref', w.order_ref, 'awb', w.awb,
      'external_ref', w.external_ref, 'note', w.note))::text,
    NULL::text, NULL::text
  FROM wallet_ledger w LEFT JOIN tenants t ON t.id = w.tenant_id`,
  detail: `SELECT jsonb_strip_nulls(jsonb_build_object('entry_type', entry_type, 'category', category, 'amount', amount,
      'order_ref', order_ref, 'awb', awb, 'external_ref', external_ref, 'note', note)) AS metadata
    FROM wallet_ledger WHERE id = $1::uuid`,
}

// tenant_kyc keeps only the latest decision per store. The detail is the decision only: tax ids, addresses and phone
// numbers stay on the KYC page.
const kyc: AuditSourceAdapter = {
  key: 'kyc',
  label: 'KYC decisions',
  enabled: true,
  list: `SELECT 'kyc:' || k.id::text, 'kyc'::text, k.reviewed_at, ${REVIEWER_KIND('k.reviewed_by')}, NULL::text,
    COALESCE(r.name, k.reviewed_by::text, 'System'), k.reviewed_by::text, ${DECISION('k.status')}, 'kyc'::text, k.id::text, k.tenant_id::text,
    ${TENANT('t', 'k.tenant_id::text')}, ${TENANT_NAME('t', 'k.tenant_id::text')},
    ('KYC ' || k.status || COALESCE(' · ' || NULLIF(btrim(k.reviewer_note), ''), ''))::text,
    jsonb_strip_nulls(jsonb_build_object('status', k.status, 'note', k.reviewer_note, 'business_name', k.business_name))::text,
    NULL::text, NULL::text
  FROM tenant_kyc k LEFT JOIN tenants t ON t.id = k.tenant_id ${REVIEWER('k.reviewed_by')}
  WHERE k.reviewed_at IS NOT NULL`,
  detail: `SELECT jsonb_strip_nulls(jsonb_build_object('status', status, 'reviewer_note', reviewer_note, 'reviewed_by', reviewed_by,
      'reviewed_at', reviewed_at, 'business_name', business_name, 'entity_type', entity_type, 'gst_registered', gst_registered)) AS metadata
    FROM tenant_kyc WHERE id = $1::uuid`,
}

const service: AuditSourceAdapter = {
  key: 'service',
  label: 'Service approvals',
  enabled: true,
  list: `SELECT 'service:' || s.tenant_id::text || ':' || s.service, 'service'::text, s.reviewed_at, ${REVIEWER_KIND('s.reviewed_by')}, NULL::text,
    COALESCE(r.name, s.reviewed_by::text, 'System'), s.reviewed_by::text, ${DECISION('s.status')}, 'service_approval'::text,
    s.service::text, s.tenant_id::text, ${TENANT('t', 's.tenant_id::text')}, ${TENANT_NAME('t', 's.tenant_id::text')},
    (initcap(s.service) || ' access ' || s.status || COALESCE(' · ' || NULLIF(btrim(s.note), ''), ''))::text,
    jsonb_strip_nulls(jsonb_build_object('service', s.service, 'status', s.status, 'note', s.note, 'requested_at', s.requested_at))::text,
    NULL::text, NULL::text
  FROM tenant_service_approvals s LEFT JOIN tenants t ON t.id = s.tenant_id ${REVIEWER('s.reviewed_by')}
  WHERE s.reviewed_at IS NOT NULL`,
  detail: `SELECT jsonb_strip_nulls(jsonb_build_object('service', service, 'status', status, 'note', note, 'requested_at', requested_at,
      'reviewed_at', reviewed_at, 'reviewed_by', reviewed_by)) AS metadata
    FROM tenant_service_approvals WHERE tenant_id = $1::uuid AND service = $2`,
  parseKey: key => {
    const j = key.indexOf(':')
    const tenant = key.slice(0, j)
    const svc = key.slice(j + 1)
    return j > 0 && UUID.test(tenant) && /^[a-z_]{1,32}$/.test(svc) ? [tenant, svc] : null
  },
}

// ── STUB: controller actions ────────────────────────────────────────────────────────────────────────────────────
// Controller members (controller_users) and their audit table (controller_audit_log) come from the Team & access
// branch. Written against that DDL; enable once both branches are merged: set `enabled: true`, add
// `controller: 'Controller actions'` to PLATFORM_AUDIT_SOURCES and drop this banner. The api-db test already runs
// this SQL against the DDL inside a rolled-back transaction.
export const CONTROLLER_AUDIT_ADAPTER: AuditSourceAdapter = {
  key: 'controller',
  label: 'Controller actions',
  enabled: false,
  list: `SELECT 'controller:' || c.id::text, 'controller'::text, c.created_at, 'controller'::text, c.actor_id::text,
    COALESCE(NULLIF(btrim(cu.name), ''), cu.email, c.actor_email, 'Controller'), COALESCE(cu.email, c.actor_email),
    c.action, c.entity_type, c.entity_id, tid.v, ${TENANT('t', 'tid.v')}, ${TENANT_NAME('t', 'tid.v')},
    c.summary, COALESCE(c.metadata, '{}'::jsonb)::text,
    CASE WHEN jsonb_typeof(c.metadata->'diff') = 'object' THEN (SELECT string_agg(k, ', ' ORDER BY k) FROM jsonb_object_keys(c.metadata->'diff') k) END,
    c.ip_address
  FROM controller_audit_log c
  LEFT JOIN controller_users cu ON cu.id = c.actor_id
  ${TENANT_OF('c')}`,
  detail: `SELECT CASE WHEN jsonb_typeof(metadata->'diff') = 'object' THEN metadata->'diff' END AS diff, metadata - 'diff' AS metadata,
      ip_address AS ip, user_agent
    FROM controller_audit_log WHERE id = $1::uuid`,
}

export const PLATFORM_AUDIT_ADAPTERS: readonly AuditSourceAdapter[] = [adminLog('admin'), adminLog('security'), provisioning, wallet, kyc, service, CONTROLLER_AUDIT_ADAPTER]

export const enabledAuditAdapters = (): AuditSourceAdapter[] => PLATFORM_AUDIT_ADAPTERS.filter(a => a.enabled)

/** The enabled adapter for an event id (`<key>:<row key>`) and its detail params; null when it is not one of ours. */
export function auditEventRef(id: string): { adapter: AuditSourceAdapter; params: string[] } | null {
  const i = id.indexOf(':')
  if (i < 1) return null
  const adapter = enabledAuditAdapters().find(a => a.key === id.slice(0, i))
  if (!adapter) return null
  const key = id.slice(i + 1)
  const params = adapter.parseKey ? adapter.parseKey(key) : UUID.test(key) ? [key] : null
  return params ? { adapter, params } : null
}
