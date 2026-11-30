import { describe, it, expect, vi } from 'vitest'
import type { Pool } from 'pg'
import {
  DB_KEY_SQL,
  EMPTY_STORE_AI,
  STORE_AI_FEATURE_SQL,
  readStoreAiCosts,
  storeAiSql,
  type StoreAiDeps,
  type StoreTarget,
} from '@controller/lib/overviews/profitability-store-ai'

const period = { from: '2026-11-01', to: '2026-11-30' }
const prev = ['2026-10-02', '2026-10-31']

const store = (slug: string): StoreTarget => ({ id: `id-${slug}`, slug })

function fakeControlPlane(key: string | null = 'cp@1') {
  const query = vi.fn(async () => ({ rows: key == null ? [] : [{ key }] }))
  return { pool: { query } as unknown as Pool, query }
}

type Rows = Record<string, unknown>[]

/** Deps whose stores answer from per-slug fixtures; records every query. */
function fakeDeps(
  stores: StoreTarget[],
  fx: Record<string, { key?: string | null; usage?: Rows; features?: Rows; fail?: string; hang?: boolean }>
) {
  const calls: { slug: string; sql: string; params: unknown[] }[] = []
  const listStores = vi.fn(async () => stores)
  const query = vi.fn(async (s: StoreTarget, sql: string, params: unknown[]): Promise<Rows> => {
    calls.push({ slug: s.slug, sql, params })
    const f = fx[s.slug] ?? {}
    if (f.hang) return new Promise<Rows>(() => {})
    if (f.fail != null) throw new Error(f.fail)
    if (sql === DB_KEY_SQL) return f.key === null ? [] : [{ key: f.key ?? `own-${s.slug}@1` }]
    if (sql === STORE_AI_FEATURE_SQL) return f.features ?? []
    return f.usage ?? []
  })
  const deps: StoreAiDeps = { listStores, query }
  return { deps, calls, listStores }
}

describe('SQL', () => {
  it('keys a database by name and server start', () => {
    expect(DB_KEY_SQL).toContain('current_database()')
    expect(DB_KEY_SQL).toContain('pg_postmaster_start_time()')
  })

  it('buckets the usage query by the period granularity', () => {
    expect(storeAiSql('day')).toContain(`date_trunc('day'`)
    expect(storeAiSql('week')).toContain(`date_trunc('week'`)
    expect(STORE_AI_FEATURE_SQL).toContain('u.feature')
  })

  it('has an empty result shape', () => {
    expect(EMPTY_STORE_AI).toEqual({ rows: [], features: [], read: 0, shared: 0, failed: [] })
  })
})

describe('readStoreAiCosts', () => {
  it('returns an empty result without stores', async () => {
    const { pool } = fakeControlPlane()
    const { deps } = fakeDeps([], {})
    expect(await readStoreAiCosts(pool, period, { deps })).toEqual(EMPTY_STORE_AI)
  })

  it('maps usage and feature rows, rounding and defaulting', async () => {
    const { pool } = fakeControlPlane()
    const s1 = store('halo')
    const { deps, calls } = fakeDeps([s1], {
      halo: {
        usage: [
          { provider: 'anthropic', cur: true, bucket: '2026-11-03', calls: '3', cost: '1.236' },
          { provider: null, cur: false, bucket: null, calls: 1, cost: 2 },
        ],
        features: [
          { provider: 'google', feature: 'embed', calls: '2', cost: '0.554' },
          { provider: null, feature: null, calls: 1, cost: 1 },
        ],
      },
    })
    const r = await readStoreAiCosts(pool, period, { deps })
    expect(r.read).toBe(1)
    expect(r.shared).toBe(0)
    expect(r.failed).toEqual([])
    expect(r.rows).toEqual([
      { tenant_id: s1.id, provider: 'anthropic', cur: true, bucket: '2026-11-03', calls: 3, cost: 1.24 },
      { tenant_id: s1.id, provider: 'unknown', cur: false, bucket: null, calls: 1, cost: 2 },
    ])
    expect(r.features).toEqual([
      { tenant_id: s1.id, provider: 'google', feature: 'embed', calls: 2, cost: 0.55 },
      { tenant_id: s1.id, provider: 'unknown', feature: '', calls: 1, cost: 1 },
    ])
    expect(calls.find(c => c.sql === storeAiSql('day'))!.params).toEqual([period.from, period.to, ...prev])
    expect(calls.find(c => c.sql === STORE_AI_FEATURE_SQL)!.params).toEqual([period.from, period.to])
  })

  it('counts a store on the control plane database as shared and never reads its usage', async () => {
    const { pool } = fakeControlPlane('cp@1')
    const { deps, calls } = fakeDeps([store('same'), store('own')], { same: { key: 'cp@1' } })
    const r = await readStoreAiCosts(pool, period, { deps, concurrency: 1 })
    expect(r.shared).toBe(1)
    expect(r.read).toBe(1)
    expect(calls.filter(c => c.slug === 'same').map(c => c.sql)).toEqual([DB_KEY_SQL])
  })

  it('reads a database two stores share only once', async () => {
    const { pool } = fakeControlPlane()
    const a = store('a')
    const { deps, calls } = fakeDeps([a, store('b')], {
      a: { key: 'pg@1', usage: [{ provider: 'anthropic', cur: true, bucket: '2026-11-01', calls: 1, cost: 1 }] },
      b: { key: 'pg@1' },
    })
    const r = await readStoreAiCosts(pool, period, { deps, concurrency: 1 })
    expect(r.read).toBe(1)
    expect(r.shared).toBe(1)
    expect(r.rows.map(x => x.tenant_id)).toEqual([a.id])
    expect(calls.filter(c => c.slug === 'b').map(c => c.sql)).toEqual([DB_KEY_SQL])
  })

  it('reads a store that reports no database key', async () => {
    const { pool } = fakeControlPlane(null)
    const { deps } = fakeDeps([store('a'), store('b')], { a: { key: null }, b: { key: null } })
    const r = await readStoreAiCosts(pool, period, { deps, concurrency: 1 })
    expect(r.read).toBe(2)
    expect(r.shared).toBe(0)
  })

  it('reports a store that throws and still reads the others', async () => {
    const { pool } = fakeControlPlane()
    const ok = store('ok')
    const { deps } = fakeDeps([store('bad'), ok, store('empty-msg')], {
      bad: { fail: 'connection refused' },
      ok: { usage: [{ provider: 'google', cur: true, bucket: '2026-11-02', calls: 1, cost: 3 }] },
      'empty-msg': { fail: '' },
    })
    const r = await readStoreAiCosts(pool, period, { deps })
    expect(r.read).toBe(1)
    expect(r.rows.map(x => x.tenant_id)).toEqual([ok.id])
    expect(r.failed).toEqual(
      expect.arrayContaining([
        { slug: 'bad', error: 'connection refused' },
        { slug: 'empty-msg', error: 'could not read' },
      ])
    )
    expect(r.failed).toHaveLength(2)
  })

  it('reports a store whose usage query fails after the key was read', async () => {
    const { pool } = fakeControlPlane()
    const deps: StoreAiDeps = {
      listStores: async () => [store('half')],
      query: async (_s, sql) => {
        if (sql === DB_KEY_SQL) return [{ key: 'half@1' }]
        throw new Error('relation "ai_usage" does not exist')
      },
    }
    const r = await readStoreAiCosts(pool, period, { deps })
    expect(r.read).toBe(0)
    expect(r.failed).toEqual([{ slug: 'half', error: 'relation "ai_usage" does not exist' }])
  })

  it('times out a store that never answers', async () => {
    const { pool } = fakeControlPlane()
    const ok = store('ok')
    const { deps } = fakeDeps([store('slow'), ok], { slow: { hang: true } })
    const r = await readStoreAiCosts(pool, period, { deps, timeoutMs: 20 })
    expect(r.failed).toHaveLength(1)
    expect(r.failed[0].slug).toBe('slow')
    expect(r.failed[0].error).toMatch(/timed out after/)
    expect(r.read).toBe(1)
  })

  it('passes the tenant id to listStores', async () => {
    const { pool } = fakeControlPlane()
    const { deps, listStores } = fakeDeps([store('a')], {})
    await readStoreAiCosts(pool, period, { deps, tenantId: 'tenant-x' })
    expect(listStores).toHaveBeenCalledWith(pool, 'tenant-x')
  })

  it('reads every store with a concurrency of one', async () => {
    const { pool } = fakeControlPlane()
    const stores = ['a', 'b', 'c', 'd', 'e'].map(store)
    const { deps } = fakeDeps(stores, {})
    const r = await readStoreAiCosts(pool, period, { deps, concurrency: 1 })
    expect(r.read).toBe(5)
    expect(r.failed).toEqual([])
  })

  it('reads every store with the default concurrency', async () => {
    const { pool } = fakeControlPlane()
    const stores = ['a', 'b', 'c', 'd', 'e', 'f'].map(store)
    const { deps } = fakeDeps(stores, {})
    expect((await readStoreAiCosts(pool, period, { deps })).read).toBe(6)
  })
})
