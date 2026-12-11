import { describe, it, expect, vi, beforeEach } from 'vitest'

// The fan-out re-grants jeffi_app after the schema lands, for a store's own Postgres only.
const pool = { query: vi.fn(), end: vi.fn().mockResolvedValue(undefined) }
vi.mock('@controller/lib/provisioning/tenant-admin-pool', async orig => ({ ...(await orig<any>()), tenantAdminPool: vi.fn(async () => pool) }))
const role = vi.hoisted(() => ({ ensureNodeAppRole: vi.fn() }))
vi.mock('@controller/lib/provisioning/node-app-role', () => role)
vi.mock('@controller/lib/provisioning/tenant-db-secret', () => ({ getOrCreateTenantDbAppPassword: vi.fn(async () => 'app-pw') }))
const cpQuery = vi.fn()
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: (...a: any[]) => cpQuery(...a) }) }))
vi.mock('@controller/lib/tenant-migrations-schema', () => ({
  buildTenantSchemaSql: () => 'SELECT 1',
  desiredTableColumns: () => new Map(),
}))

import { runMigrationFanout } from '@controller/lib/tenant-migrations'

const target = (over: Record<string, unknown>) => ({ id: 't1', slug: 'acme', rds_endpoint: 'h', rds_port: 5432, rds_db: 'jeffi_stores', region: 'us-east-1', iam_auth: null, db_secret_ref: null, ...over })
const tenants = (t: unknown) =>
  cpQuery.mockImplementation(async (text: string) => (/FROM tenants/.test(text) ? { rows: [t] } : /FROM tenant_migration_runs/.test(text) ? { rows: [] } : { rows: [], rowCount: 1 }))

beforeEach(() => {
  vi.clearAllMocks()
  pool.query.mockResolvedValue({ rows: [] })
})

describe('schema fan-out and jeffi_app', () => {
  it('grants the app role after the schema on a store\'s own Postgres', async () => {
    tenants(target({ iam_auth: false, db_secret_ref: 'jeffi/tenant-db/acme' }))
    const r = await runMigrationFanout('sha1')
    expect(r).toMatchObject({ applied: 1, failed: 0 })
    expect(role.ensureNodeAppRole).toHaveBeenCalledWith(pool, 'app-pw')
    expect(pool.query.mock.invocationCallOrder[0]).toBeLessThan(role.ensureNodeAppRole.mock.invocationCallOrder[0])
  })

  it('leaves RDS stores alone', async () => {
    tenants(target({ iam_auth: true, db_secret_ref: null }))
    await runMigrationFanout('sha2')
    expect(role.ensureNodeAppRole).not.toHaveBeenCalled()
  })

  it('a failed grant fails that store\'s run, not the others', async () => {
    tenants(target({ iam_auth: false, db_secret_ref: 'jeffi/tenant-db/acme' }))
    role.ensureNodeAppRole.mockRejectedValueOnce(new Error('role boom'))
    const r = await runMigrationFanout('sha3')
    expect(r).toMatchObject({ failed: 1, failures: [{ slug: 'acme', error: 'role boom' }] })
  })
})
