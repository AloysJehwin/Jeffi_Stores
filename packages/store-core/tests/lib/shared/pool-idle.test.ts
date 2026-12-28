// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Each pool's settings, captured where every pool is made.
const made = vi.hoisted(() => [] as Record<string, unknown>[])
vi.mock('@/lib/shared/pg-pool', () => ({
  createPgPool: (config: Record<string, unknown>) => {
    made.push(config)
    return { totalCount: 0, idleCount: 0, query: async () => ({ rows: [] }), on() {}, end: async () => {} }
  },
  rdsSslOption: () => undefined,
  rdsIamPassword: () => async () => 'token',
  dbSslConfig: () => undefined,
  sslFromConfig: () => undefined,
  stripSslParams: (u: string) => u,
  isRdsUrl: () => false,
}))
vi.mock('@/lib/live/pool', () => ({ announcePoolWrites: () => {}, CONTROL_PLANE_LIVE: 'control-plane' }))

const KEEP = { min: 1, idleTimeoutMillis: 600_000, keepAlive: true, keepAliveInitialDelayMillis: 10_000 }

beforeEach(() => {
  made.length = 0
  vi.stubEnv('DATABASE_URL', 'postgres://app:pw@db.test:5432/shop')
  vi.stubEnv('CONTROL_PLANE_DATABASE_URL', '')
  vi.stubEnv('CONTROL_PLANE_IAM_AUTH', '')
  vi.stubEnv('RDS_IAM_AUTH', '')
  vi.stubEnv('SERVICE_TENANT_SLUG', '')
})

describe('database pools keep their connections', () => {
  it('the main pool keeps one, and the others ten idle minutes', async () => {
    const { pingDb } = await import('@/lib/shared/db')
    await expect(pingDb()).resolves.toBe('ok')
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject(KEEP)
  })

  it('so does the control-plane pool, read once a minute per host for store lookups', async () => {
    const { controlPlanePool } = await import('@/lib/tenant-registry/shared')
    controlPlanePool()
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject(KEEP)
  })
})
