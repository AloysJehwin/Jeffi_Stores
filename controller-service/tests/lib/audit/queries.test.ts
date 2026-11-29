import { describe, it, expect, vi, beforeEach } from 'vitest'
import { normalizeQuery } from '@jeffi/list-filters'

vi.mock('@/lib/platform-audit/access', () => ({ assertAuditAccess: vi.fn() }))
const client = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
const run = vi.hoisted(() => ({
  withTimeout: vi.fn<(...a: any[]) => any>((_db: unknown, _t: unknown, fn: (c: unknown) => unknown) => fn(client)),
  cappedCount: vi.fn<(...a: any[]) => any>(async () => ({ count: 3, capped: false })),
}))
vi.mock('@/lib/filters/run', () => run)

import { AUDIT_PAGE_SIZE, getPlatformAuditEvent, listPlatformAudit, listPlatformAuditRows, parseAuditId } from '@controller/lib/audit/queries'
import { PLATFORM_AUDIT_ENTITY } from '@/lib/filters/entities/platform-audit'

const UID = '0f762543-2016-4399-949d-3c01468237eb'
const TENANT = 'fb664303-17cb-4d5b-afc1-cd08b315ca06'
const row = { id: `security:${UID}`, source: 'security', at: new Date('2026-11-29T08:27:56Z'), actor: 'Asha', actor_email: 'a@b.c', action: 'login', entity_type: 'admin', entity_id: 'x', tenant: 'platform', tenant_name: 'Platform (flagship)', summary: 'Signed in', fields: null, ip_masked: '10.1.x.x' }

beforeEach(() => {
  client.query.mockReset().mockResolvedValue({ rows: [row] })
  run.withTimeout.mockClear()
  run.cappedCount.mockClear()
})

describe('parseAuditId', () => {
  it('splits a source and its key', () => {
    expect(parseAuditId(`admin:${UID}`)).toEqual({ source: 'admin', params: [UID] })
    expect(parseAuditId(`wallet:${UID}`)).toEqual({ source: 'wallet', params: [UID] })
    expect(parseAuditId(`service:${TENANT}:messaging`)).toEqual({ source: 'service', params: [TENANT, 'messaging'] })
  })

  it('rejects unknown sources, bad ids and injection attempts', () => {
    for (const bad of ['', UID, `nope:${UID}`, 'admin:1', `admin:${UID}'--`, `service:${TENANT}`, `service:${TENANT}:Bad-Name`, `service:x:messaging`, `constructor:${UID}`])
      expect(parseAuditId(bad)).toBeNull()
  })
})

describe('listPlatformAuditRows', () => {
  it('reads one newest-first page from the control-plane DB with ISO times', async () => {
    const q = normalizeQuery(PLATFORM_AUDIT_ENTITY, new URLSearchParams('source=security&from=2026-11-01'))
    const rows = await listPlatformAuditRows(q, 3)
    expect(run.withTimeout).toHaveBeenCalledWith('control', '15s', expect.any(Function))
    const [sql, params] = client.query.mock.calls[0]
    expect(sql).toContain('ORDER BY e.at DESC, e.id DESC')
    expect(sql).toContain(`LIMIT ${AUDIT_PAGE_SIZE} OFFSET ${2 * AUDIT_PAGE_SIZE}`)
    expect(sql).toContain('AS ip_masked')
    expect(sql).not.toContain('host(e.ip) AS')
    expect(params).toEqual(expect.arrayContaining(['security', '2026-11-01']))
    expect(rows[0].at).toBe('2026-11-29T08:27:56.000Z')
  })

  it('clamps the page to a sane range', async () => {
    await listPlatformAuditRows({}, -4)
    expect(client.query.mock.calls[0][0]).toContain('OFFSET 0')
    await listPlatformAuditRows({}, Number.NaN)
    expect(client.query.mock.calls[1][0]).toContain('OFFSET 0')
    await listPlatformAuditRows({}, 1e9)
    expect(client.query.mock.calls[2][0]).toContain(`OFFSET ${1999 * AUDIT_PAGE_SIZE}`)
  })
})

describe('listPlatformAudit', () => {
  it('returns the first page with a capped count, skipping the context guard', async () => {
    run.cappedCount.mockResolvedValueOnce({ count: 10_000, capped: true })
    const res = await listPlatformAudit({})
    expect(res).toMatchObject({ total: 10_000, capped: true })
    expect(res.rows).toHaveLength(1)
    expect(run.cappedCount).toHaveBeenCalledWith(PLATFORM_AUDIT_ENTITY, {}, 10_000, {})
  })
})

describe('getPlatformAuditEvent', () => {
  it('returns an admin event with its diff, metadata and full IP', async () => {
    client.query.mockResolvedValueOnce({ rows: [{ diff: { price: { from: 1, to: 2 } }, metadata: { kind: 'sign_in_security' }, ip: '10.1.2.3', user_agent: 'UA' }] })
    const d = await getPlatformAuditEvent(`security:${UID}`)
    expect(d).toEqual({ id: `security:${UID}`, source: 'security', diff: { price: { from: 1, to: 2 } }, metadata: { kind: 'sign_in_security' }, ip: '10.1.2.3', user_agent: 'UA' })
    const [sql, params] = client.query.mock.calls[0]
    expect(sql).toContain('FROM admin_audit_log WHERE id = $1::uuid')
    expect(params).toEqual([UID])
  })

  it('reads each source from its own table', async () => {
    const cases: [string, string][] = [
      [`provisioning:${UID}`, 'FROM provisioning_step_events'],
      [`wallet:${UID}`, 'FROM wallet_ledger'],
      [`kyc:${UID}`, 'FROM tenant_kyc'],
      [`service:${TENANT}:documents`, 'FROM tenant_service_approvals WHERE tenant_id = $1::uuid AND service = $2'],
    ]
    for (const [id, from] of cases) {
      client.query.mockResolvedValueOnce({ rows: [{ metadata: { status: 'approved' } }] })
      const d = await getPlatformAuditEvent(id)
      expect(d).toMatchObject({ id, diff: null, metadata: { status: 'approved' }, ip: null, user_agent: null })
      expect(client.query.mock.calls.at(-1)![0]).toContain(from)
    }
  })

  it('keeps KYC tax ids and contact details out of the detail', async () => {
    client.query.mockResolvedValueOnce({ rows: [{ metadata: {} }] })
    await getPlatformAuditEvent(`kyc:${UID}`)
    const sql = client.query.mock.calls[0][0] as string
    for (const col of ['pan', 'gst_number', 'mobile', 'business_address']) expect(sql).not.toMatch(new RegExp(`'${col}'`))
  })

  it('treats empty diffs and metadata as none', async () => {
    client.query.mockResolvedValueOnce({ rows: [{ diff: {}, metadata: [], ip: null }] })
    expect(await getPlatformAuditEvent(`admin:${UID}`)).toMatchObject({ diff: null, metadata: null })
  })

  it('returns null for an unknown id or a missing row, without querying a bad id', async () => {
    expect(await getPlatformAuditEvent('admin:not-a-uuid')).toBeNull()
    expect(client.query).not.toHaveBeenCalled()
    client.query.mockResolvedValueOnce({ rows: [] })
    expect(await getPlatformAuditEvent(`wallet:${UID}`)).toBeNull()
  })
})
