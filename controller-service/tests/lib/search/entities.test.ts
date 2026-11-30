import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: h.query }) }))

import { searchControllerRecords } from '@controller/lib/search/entities'

const tenantRow = { id: 't1', slug: 'acme', display_name: 'Acme Audio', status: 'active', owner_email: 'o@acme.test' }

// Answers by the table the SQL reads, so each source gets its own rows.
function answer(rows: Record<string, unknown[]>) {
  h.query.mockImplementation(async (sql: string) => {
    const key = /FROM provisioning_jobs/.test(sql) ? 'provisioning' : /FROM owner_support_conversations/.test(sql) ? 'support' : /FROM controller_users/.test(sql) ? 'team' : /FROM owners o/.test(sql) ? 'owners' : 'tenants'
    return { rows: rows[key] ?? [] }
  })
}

beforeEach(() => h.query.mockReset())

describe('searchControllerRecords', () => {
  it('ignores queries under two characters', async () => {
    expect(await searchControllerRecords(' a ', 'administrator')).toEqual([])
    expect(h.query).not.toHaveBeenCalled()
  })

  it('searches every type for an administrator and shapes the hits', async () => {
    answer({
      tenants: [tenantRow],
      owners: [{ id: 'o1', name: 'Ola', email: 'o@acme.test', tenant_id: 't1', display_name: 'Acme Audio', slug: 'acme' }],
      team: [{ id: 'u1', name: null, email: 'dev@jeffi.test', role: 'developer', status: 'active' }],
      support: [{ id: 'c1', subject: 'Cannot log in', contact_name: null, contact_email: null, channel: 'email', status: 'open', owner_email: 'o@acme.test', tenant_name: 'Acme Audio' }],
      provisioning: [{ id: 'j1', tenant_id: 't1', step: 'dns', status: 'failed', slug: 'acme', display_name: 'Acme Audio' }],
    })
    const groups = await searchControllerRecords('acme', 'administrator')
    expect(groups.map(g => g.type)).toEqual(['tenants', 'owners', 'team', 'support', 'provisioning'])
    expect(groups[0].items[0]).toEqual({ id: 't1', label: 'Acme Audio', sublabel: 'acme · o@acme.test · active', href: '/tenants/t1' })
    expect(groups[1].items[0]).toMatchObject({ label: 'Ola', href: '/tenants/t1' })
    expect(groups[2].items[0]).toMatchObject({ label: 'dev@jeffi.test', sublabel: 'developer · active', href: '/team' })
    expect(groups[3].items[0]).toMatchObject({ label: 'Cannot log in', href: '/support?c=c1' })
    expect(groups[4].items[0]).toMatchObject({ href: '/tenants/t1?tab=provisioning', sublabel: 'dns · failed' })
  })

  it('runs only the types the member’s scopes allow', async () => {
    answer({ tenants: [tenantRow], support: [{ id: 'c1', subject: 'Hi', channel: 'chat', status: 'open' }], team: [{ id: 'u1', email: 'x@y.test', role: 'viewer', status: 'active' }] })
    const groups = await searchControllerRecords('acme', 'support')
    expect(groups.map(g => g.type)).toEqual(['tenants', 'support'])
    const sql = h.query.mock.calls.map(c => c[0] as string).join(' ')
    expect(sql).not.toContain('controller_users')
    expect(sql).not.toContain('provisioning_jobs')
    expect(await searchControllerRecords('acme', { role: 'viewer', scopes: ['pricing:read'] })).toEqual([])
  })

  it('passes the term as parameters with LIKE wildcards escaped', async () => {
    answer({})
    await searchControllerRecords("50%_off'; DROP TABLE tenants;--", 'administrator')
    for (const [sql, params] of h.query.mock.calls) {
      expect(sql).not.toContain('DROP TABLE')
      expect(params[0]).toContain('50\\%\\_off')
    }
  })

  it('survives one source failing', async () => {
    answer({ tenants: [tenantRow] })
    const ok = h.query.getMockImplementation()!
    h.query.mockImplementation(async (sql: string, p: unknown[]) => {
      if (/controller_users/.test(sql)) throw new Error('boom')
      return ok(sql, p)
    })
    const groups = await searchControllerRecords('acme', 'administrator')
    expect(groups.map(g => g.type)).toEqual(['tenants'])
  })

  it('opens a store on a tab when the query names one ("acme kyc")', async () => {
    answer({ tenants: [tenantRow] })
    const groups = await searchControllerRecords('acme kyc', 'administrator')
    expect(groups[0]).toMatchObject({ type: 'tenant_tabs', label: 'Stores · KYC' })
    expect(groups[0].items[0]).toMatchObject({ id: 't1:kyc', label: 'Acme Audio › KYC', href: '/tenants/t1?tab=kyc' })
    // The store name alone was searched for the jump.
    expect(h.query.mock.calls[0][1][0]).toBe('%acme%')
  })

  it('does not treat a short word as a tab', async () => {
    answer({ tenants: [tenantRow] })
    const groups = await searchControllerRecords('acme at', 'administrator')
    expect(groups.some(g => g.type === 'tenant_tabs')).toBe(false)
  })
})
