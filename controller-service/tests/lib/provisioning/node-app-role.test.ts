import { describe, it, expect, vi, beforeEach } from 'vitest'

const pool = vi.hoisted(() => ({ withTenantAdminPool: vi.fn() }))
vi.mock('@controller/lib/provisioning/tenant-admin-pool', async orig => ({ ...(await orig<any>()), withTenantAdminPool: pool.withTenantAdminPool }))
vi.mock('@controller/lib/provisioning/tenant-db-secret', () => ({ getOrCreateTenantDbAppPassword: vi.fn(async () => 'app-pw') }))

import { ensureNodeAppRole, ensureStoreAppRole } from '@controller/lib/provisioning/node-app-role'

// A client that answers format() the way the server would, so the statement it runs can be inspected.
function fakePool(roleExists: boolean) {
  const sent: { text: string; params?: unknown[] }[] = []
  const client = {
    query: vi.fn(async (text: string, params?: unknown[]) => {
      sent.push({ text, params })
      if (text.startsWith('SELECT 1 FROM pg_roles')) return { rowCount: roleExists ? 1 : 0, rows: [] }
      if (text.includes('%L')) return { rows: [{ s: `${params![0]} ROLE jeffi_app WITH LOGIN PASSWORD '${params![1]}'` }] }
      if (text.startsWith('SELECT format')) return { rows: [{ format: 'GRANT CONNECT ON DATABASE jeffi_stores TO jeffi_app' }] }
      return { rows: [] }
    }),
    release: vi.fn(),
  }
  return { sent, client, pool: { connect: vi.fn(async () => client) } as any }
}

beforeEach(() => vi.clearAllMocks())

describe('ensureNodeAppRole', () => {
  it('turns statement logging off before the password is used, and back on after', async () => {
    const f = fakePool(false)
    await ensureNodeAppRole(f.pool, 'app-pw')
    const texts = f.sent.map(s => s.text)
    expect(texts[0]).toBe(`SET log_statement = 'none'`)
    const pwStmt = f.sent.findIndex(s => s.text === "CREATE ROLE jeffi_app WITH LOGIN PASSWORD 'app-pw'")
    expect(pwStmt).toBeGreaterThan(1) // after both logging switches
    expect(texts.filter(t => t.includes('CREATE ROLE'))).toHaveLength(1) // only the one format() built server-side
    expect(texts.at(-2)).toBe('RESET log_statement')
    expect(f.client.release).toHaveBeenCalled()
    // The password appears only as a bind parameter or in the statement run under log_statement=none.
    const carrying = f.sent.filter(s => JSON.stringify(s).includes('app-pw'))
    expect(carrying.every(s => f.sent.indexOf(s) > 0)).toBe(true)
  })

  it('creates a missing role, alters an existing one, with the restricted attributes', async () => {
    const make = fakePool(false)
    await ensureNodeAppRole(make.pool, 'app-pw')
    expect(make.sent.find(s => s.text.includes('%L'))!.params![0]).toBe('CREATE')
    expect(make.sent.find(s => s.text.includes('%L'))!.text).toContain('LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS')
    const alter = fakePool(true)
    await ensureNodeAppRole(alter.pool, 'app-pw')
    expect(alter.sent.find(s => s.text.includes('%L'))!.params![0]).toBe('ALTER')
  })

  it('grants rows on tables and sequences, now and for the admin\'s future ones', async () => {
    const f = fakePool(false)
    await ensureNodeAppRole(f.pool, 'app-pw')
    const all = f.sent.map(s => s.text).join('\n')
    expect(all).toContain('GRANT USAGE ON SCHEMA public TO jeffi_app')
    expect(all).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO jeffi_app')
    expect(all).toContain('GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO jeffi_app')
    expect(all).toContain('ALTER DEFAULT PRIVILEGES FOR ROLE jeffi IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO jeffi_app')
    expect(all).toContain('ALTER DEFAULT PRIVILEGES FOR ROLE jeffi IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO jeffi_app')
    expect(f.sent.map(s => s.text)).toContain('GRANT CONNECT ON DATABASE jeffi_stores TO jeffi_app')
    expect(all).not.toMatch(/CREATE ON SCHEMA/)
  })

  it('releases the client when a statement fails', async () => {
    const f = fakePool(false)
    f.client.query.mockRejectedValueOnce(new Error('boom'))
    await expect(ensureNodeAppRole(f.pool, 'app-pw')).rejects.toThrow('boom')
    expect(f.client.release).toHaveBeenCalled()
  })
})

describe('ensureStoreAppRole', () => {
  it('runs on the store database as the admin, with the stored app password', async () => {
    const f = fakePool(true)
    pool.withTenantAdminPool.mockImplementation(async (_t: any, fn: any) => fn(f.pool))
    await ensureStoreAppRole('acme', 'admin-pw')
    expect(pool.withTenantAdminPool).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'acme-postgres.tenant-acme.svc.cluster.local', dbName: 'jeffi_stores', dbPassword: 'admin-pw' }),
      expect.any(Function)
    )
    expect(f.sent.some(s => s.params?.[1] === 'app-pw')).toBe(true)
  })
})
