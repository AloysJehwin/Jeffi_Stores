import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const pg = vi.hoisted(() => ({ configs: [] as any[] }))
vi.mock('@/lib/shared/pg-pool', async orig => ({ ...(await orig<any>()), createPgPool: (c: any) => (pg.configs.push(c), { end: vi.fn() }) }))
vi.mock('@/lib/shared/db-secret', () => ({ fetchDbSecret: vi.fn(async () => ({ password: 'sm-pw' })) }))

import { tenantAdminPool } from '@controller/lib/provisioning/tenant-admin-pool'

const NODE = { endpoint: 'acme-postgres.tenant-acme.svc.cluster.local', dbName: 'jeffi_stores', iamAuth: false, dbSecretRef: 'jeffi/tenant-db/acme' }
const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----'

beforeEach(() => {
  pg.configs.length = 0
  delete process.env.DB_SSL_CA
})
afterEach(() => {
  delete process.env.DB_SSL_CA
})

describe('tenantAdminPool, node mode', () => {
  it('logs in as jeffi and verifies the server against DB_SSL_CA when set', async () => {
    process.env.DB_SSL_CA = PEM
    await tenantAdminPool(NODE)
    expect(pg.configs[0]).toMatchObject({ user: 'jeffi', password: 'sm-pw', ssl: { rejectUnauthorized: true, ca: PEM } })
  })

  it('without DB_SSL_CA keeps the unverified TLS', async () => {
    await tenantAdminPool(NODE)
    expect(pg.configs[0].ssl).toEqual({ rejectUnauthorized: false })
  })
})
