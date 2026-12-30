// @vitest-environment node
//
// DB-backed (jeffi_test): the controller's platform audit timeline runs its real UNION over admin_audit_log,
// provisioning_step_events, wallet_ledger, tenant_kyc and tenant_service_approvals. Seeds one store with one event
// per source, then lists, filters, counts, looks up value help, exports and loads each event in full. Only the
// request-bound access check is mocked.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, FIXTURES, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('@/lib/platform-audit/access', () => ({ assertAuditAccess: vi.fn(async () => {}) }))

describe.skipIf(!API_DB_ENABLED)('platform audit timeline (real DB)', () => {
  let cp: any
  let q: typeof import('@controller/lib/audit/queries')
  let lf: typeof import('@jeffi/list-filters')
  let run: typeof import('@/lib/filters/run')
  let entity: typeof import('@/lib/filters/entities/platform-audit')
  let sources: typeof import('@/lib/platform-audit/sources')
  const tenantId = crypto.randomUUID()
  const ownerId = crypto.randomUUID()
  const slug = 'apitest-audit-' + crypto.randomBytes(3).toString('hex')
  const ids = { admin: crypto.randomUUID(), security: crypto.randomUUID(), wallet: crypto.randomUUID(), pse: crypto.randomUUID(), kyc: crypto.randomUUID() }
  const from = '2026-01-01'
  const query = (qs: string) => lf.normalizeQuery(entity.PLATFORM_AUDIT_ENTITY, new URLSearchParams(qs))

  beforeAll(async () => {
    requireTestDb()
    lf = await import('@jeffi/list-filters')
    entity = await import('@/lib/filters/entities/platform-audit')
    run = await import('@/lib/filters/run')
    sources = await import('@/lib/platform-audit/sources')
    q = await import('@controller/lib/audit/queries')
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    await cp.query(`INSERT INTO owners (id, email) VALUES ($1, $2)`, [ownerId, `${slug}@jeffi.test`])
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status) VALUES ($1, $2, 'Audit Test Store', 'active')`, [tenantId, slug])
    await cp.query(
      `INSERT INTO admin_audit_log (id, admin_id, action, entity_type, entity_id, summary, diff, metadata, ip_address, user_agent, created_at) VALUES
       ($1, $3, 'update', 'tenant', $4, 'Wallet credited for the audit store', '{"balance":{"from":0,"to":50}}', '{"source":"platform-admin"}', '203.0.113.45', 'UA-test', now() - interval '3 minutes'),
       ($2, $3, 'login', 'admin', $3, 'Signed in to the controller', NULL, $5, '2001:db8:85a3::8a2e:370:7334', 'UA-test', now() - interval '2 minutes')`,
      [ids.admin, ids.security, FIXTURES.adminId, tenantId, JSON.stringify({ kind: 'sign_in_security', tenantId, methods: ['passkey'] })]
    )
    await cp.query(`INSERT INTO wallet_ledger (id, tenant_id, entry_type, amount, category, note, occurred_at) VALUES ($1, $2, 'debit', -12.5, 'sms', 'audit test', now() - interval '4 minutes')`, [ids.wallet, tenantId])
    await cp.query(
      `INSERT INTO provisioning_step_events (id, job_id, tenant_id, step, status, message, detail, duration_ms, created_at) VALUES ($1, $2, $3, 'create_db', 'error', 'quota hit', '{"db":"x"}', 1200, now() - interval '5 minutes')`,
      [ids.pse, crypto.randomUUID(), tenantId]
    )
    await cp.query(
      `INSERT INTO tenant_kyc (id, tenant_id, owner_id, pan, status, reviewer_note, reviewed_by, reviewed_at) VALUES ($1, $2, $3, 'ABCDE1234F', 'rejected', 'blurry scan', 'nobody@jeffi.test', now() - interval '6 minutes')`,
      [ids.kyc, tenantId, ownerId]
    )
    await cp.query(`INSERT INTO tenant_service_approvals (tenant_id, service, status, reviewed_at, reviewed_by, note) VALUES ($1, 'messaging', 'approved', now() - interval '7 minutes', 'nobody@jeffi.test', 'ok')`, [tenantId])
  })

  afterAll(async () => {
    await cp.query(`DELETE FROM tenant_service_approvals WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM tenant_kyc WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM provisioning_step_events WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM wallet_ledger WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM admin_audit_log WHERE id = ANY($1::uuid[])`, [[ids.admin, ids.security]]).catch(() => {})
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM owners WHERE id = $1`, [ownerId]).catch(() => {})
    await endPool()
  })

  it('merges every source for the store, newest first, with masked IPs', async () => {
    const res = await q.listPlatformAudit(query(`tenant=${slug}&from=${from}`))
    expect(res.total).toBe(6)
    expect(res.rows.map(r => r.source)).toEqual(['security', 'admin', 'wallet', 'provisioning', 'kyc', 'service'])
    const [sec, adm, wal, pse, kyc, svc] = res.rows
    expect(res.rows.map(r => r.actor_kind)).toEqual(['store_admin', 'store_admin', 'system', 'system', 'store_admin', 'store_admin'])
    expect(sec).toMatchObject({ action: 'login', tenant: slug, tenant_name: 'Audit Test Store', ip_masked: '2001:db8:85a3:x' })
    expect(adm).toMatchObject({ entity_type: 'tenant', entity_id: tenantId, fields: 'balance', ip_masked: '203.0.x.x' })
    expect(wal).toMatchObject({ action: 'debit', actor: 'System', summary: 'Sms · -₹12.50 · audit test', ip_masked: null })
    expect(pse).toMatchObject({ action: 'step_error', entity_type: 'provisioning_job', summary: 'create_db: quota hit' })
    expect(kyc).toMatchObject({ action: 'reject', actor: 'nobody@jeffi.test', summary: 'KYC rejected · blurry scan' })
    expect(svc).toMatchObject({ action: 'approve', entity_id: 'messaging', id: `service:${tenantId}:messaging` })
    expect(JSON.stringify(res.rows)).not.toContain('203.0.113.45')
  })

  it('filters by source, action and search, and pages', async () => {
    const wal = await q.listPlatformAudit(query(`tenant=${slug}&from=${from}&source=wallet|kyc`))
    expect(wal.rows.map(r => r.source)).toEqual(['wallet', 'kyc'])
    const act = await q.listPlatformAudit(query(`tenant=${slug}&from=${from}&action=approve`))
    expect(act.rows.map(r => r.source)).toEqual(['service'])
    const found = await q.listPlatformAudit(query(`tenant=${slug}&from=${from}&search=passkey`))
    expect(found.rows.map(r => r.source)).toEqual(['security'])
    expect(await q.listPlatformAuditRows(query(`tenant=${slug}&from=${from}`), 2)).toEqual([])
  })

  it('serves value help through the registry runner', async () => {
    const res = await run.getFilterValues(entity.PLATFORM_AUDIT_ENTITY as any, 'tenant', query(`from=${from}`), { search: slug })
    expect(res?.values).toEqual([{ value: slug, count: 6 }])
  })

  it('exports the same rows, oldest first, with the full IP on request', async () => {
    const eq = lf.exportQuery(entity.PLATFORM_AUDIT_ENTITY, query(`tenant=${slug}&from=${from}`), { limit: 10 })!
    const rows = await run.withTimeout('control', '15s', c => c.query(eq.sql, eq.params).then(r => r.rows))
    expect(rows.map((r: any) => r.source)).toEqual(['Service approvals', 'KYC decisions', 'Provisioning', 'Wallet ledger', 'Admin actions', 'Sign-in security'])
    expect(rows[4]).toMatchObject({ ip: '203.0.113.45', ip_masked: '203.0.x.x', store: slug })
  })

  it('filters by actor type', async () => {
    const sys = await q.listPlatformAudit(query(`tenant=${slug}&from=${from}&actor_kind=system`))
    expect(sys.rows.map(r => r.source)).toEqual(['wallet', 'provisioning'])
  })

  it('runs the controller audit source against its DDL, merged with another source (rolled back)', async () => {
    const stub = sources.CONTROLLER_AUDIT_ADAPTER
    const admin = sources.PLATFORM_AUDIT_ADAPTERS.find(a => a.key === 'admin')!
    const c = await cp.connect()
    try {
      await c.query('BEGIN')
      await c.query(`CREATE TABLE IF NOT EXISTS controller_users (id uuid DEFAULT gen_random_uuid() NOT NULL, email text NOT NULL, name text, role text NOT NULL)`)
      await c.query(`CREATE TABLE IF NOT EXISTS controller_audit_log (id uuid DEFAULT gen_random_uuid() NOT NULL, actor_id uuid, actor_email text,
        action text NOT NULL, entity_type text NOT NULL, entity_id text, summary text NOT NULL, metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
        ip_address text, user_agent text, created_at timestamp with time zone DEFAULT now() NOT NULL)`)
      const uid = (await c.query(`INSERT INTO controller_users (email, name, role) VALUES ('dev@jeffi.test', 'Dev One', 'developer') RETURNING id`)).rows[0].id
      const ev = (
        await c.query(
          `INSERT INTO controller_audit_log (actor_id, actor_email, action, entity_type, entity_id, summary, metadata, ip_address, user_agent)
           VALUES ($1, 'dev@jeffi.test', 'update', 'tenant', $2, 'Changed the plan', $3, '198.51.100.7', 'UA-ctl') RETURNING id`,
          [uid, tenantId, JSON.stringify({ diff: { plan: { from: 'basic', to: 'pro' } }, reason: 'upgrade' })]
        )
      ).rows[0].id
      const rows = (
        await c.query(`SELECT e.*, ${entity.MASKED_IP_SQL()} AS ip_masked FROM ((${admin.list}) UNION ALL (${stub.list})) e WHERE e.source = 'controller'`)
      ).rows
      expect(rows).toEqual([
        expect.objectContaining({ id: `controller:${ev}`, actor_kind: 'controller', actor: 'Dev One', actor_email: 'dev@jeffi.test', tenant: slug, fields: 'plan', ip_masked: '198.51.x.x' }),
      ])
      const d = (await c.query(stub.detail, [ev])).rows[0]
      expect(d).toMatchObject({ diff: { plan: { from: 'basic', to: 'pro' } }, metadata: { reason: 'upgrade' }, ip: '198.51.100.7', user_agent: 'UA-ctl' })
    } finally {
      await c.query('ROLLBACK')
      c.release()
    }
  })

  it('loads each event in full, keeping KYC ids out', async () => {
    const adm = await q.getPlatformAuditEvent(`admin:${ids.admin}`)
    expect(adm).toMatchObject({ diff: { balance: { from: 0, to: 50 } }, metadata: { source: 'platform-admin' }, ip: '203.0.113.45', user_agent: 'UA-test' })
    expect((await q.getPlatformAuditEvent(`wallet:${ids.wallet}`))?.metadata).toMatchObject({ entry_type: 'debit', category: 'sms' })
    expect((await q.getPlatformAuditEvent(`provisioning:${ids.pse}`))?.metadata).toMatchObject({ step: 'create_db', status: 'error', duration_ms: 1200 })
    const kyc = await q.getPlatformAuditEvent(`kyc:${ids.kyc}`)
    expect(kyc?.metadata).toMatchObject({ status: 'rejected', reviewer_note: 'blurry scan' })
    expect(JSON.stringify(kyc)).not.toContain('ABCDE1234F')
    expect((await q.getPlatformAuditEvent(`service:${tenantId}:messaging`))?.metadata).toMatchObject({ service: 'messaging', status: 'approved' })
    expect(await q.getPlatformAuditEvent(`wallet:${crypto.randomUUID()}`)).toBeNull()
  })
})
