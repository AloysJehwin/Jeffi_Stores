import type { Pool } from 'pg'
import { bucketFor, previousPeriod, type Period } from '@/lib/overview/period'
import { inIst, istBucket, num, periodParams, round2 } from './ecom-platform'

// AI provider cost logged in the stores' own databases. ai_usage is a tenant-set table with no tenant_id: the
// control-plane queries (profitability) cover the flagship database, and this reads every active store that has a
// database of its own. A database that turns out to be the control plane's (same name, same server start) or an
// earlier store's is skipped, so nothing is counted twice; a store that can't be read is reported, not guessed.

export interface StoreTarget {
  id: string
  slug: string
}

export interface StoreAiRow {
  tenant_id: string
  provider: string
  cur: boolean
  /** Bucket start (IST date) for current-period rows; null for the previous period. */
  bucket: string | null
  calls: number
  cost: number
}

/** This period's cost by provider and feature. */
export interface StoreAiFeatureRow {
  tenant_id: string
  provider: string
  feature: string
  calls: number
  cost: number
}

export interface StoreAiResult {
  rows: StoreAiRow[]
  features?: StoreAiFeatureRow[]
  /** Store databases read. */
  read: number
  /** Stores whose database was already counted (the control plane's, or another store's). */
  shared: number
  failed: { slug: string; error: string }[]
}

export interface StoreAiDeps {
  listStores: (pool: Pool, tenantId?: string | null) => Promise<StoreTarget[]>
  query: (store: StoreTarget, sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>
}

export const EMPTY_STORE_AI: StoreAiResult = { rows: [], features: [], read: 0, shared: 0, failed: [] }

export const DB_KEY_SQL = `SELECT current_database() || '@' || pg_postmaster_start_time()::text AS key`

export const storeAiSql = (bucket: string) =>
  `SELECT u.provider, ${inIst('u.created_at', 1, 2)} AS cur,
          CASE WHEN ${inIst('u.created_at', 1, 2)} THEN ${istBucket('u.created_at', bucket)}::text END AS bucket,
          count(*)::int AS calls, COALESCE(SUM(u.cost_inr), 0)::numeric AS cost
   FROM ai_usage u
   WHERE ${inIst('u.created_at', 1, 2)} OR ${inIst('u.created_at', 3, 4)}
   GROUP BY 1, 2, 3`

export const STORE_AI_FEATURE_SQL = `SELECT u.provider, u.feature, count(*)::int AS calls, COALESCE(SUM(u.cost_inr), 0)::numeric AS cost
   FROM ai_usage u WHERE ${inIst('u.created_at', 1, 2)} GROUP BY 1, 2`

async function defaultDeps(): Promise<StoreAiDeps> {
  const [{ lookupTenantContextById }, db] = await Promise.all([import('@/lib/tenant-registry'), import('@/lib/shared/db')])
  return {
    listStores: async (pool, tenantId) =>
      (
        await pool.query(
          `SELECT t.id::text AS id, t.slug FROM tenants t JOIN tenant_infra i ON i.tenant_id = t.id
           WHERE t.status = 'active' AND i.rds_endpoint IS NOT NULL${tenantId ? ' AND t.id = $1::uuid' : ''} ORDER BY t.slug`,
          tenantId ? [tenantId] : []
        )
      ).rows as StoreTarget[],
    query: async (store, sql, params) => {
      const ctx = await lookupTenantContextById(store.id)
      if (!ctx) throw new Error('store database not reachable')
      return db.runWithTenantContext(ctx, () => db.queryMany(sql, params))
    },
  }
}

const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms / 1000}s`)), ms).unref?.())])

/** Each own-database store's AI cost for the period and the previous one, a few stores at a time. */
export async function readStoreAiCosts(
  pool: Pool,
  cur: Period,
  opts: { tenantId?: string | null; deps?: StoreAiDeps; concurrency?: number; timeoutMs?: number } = {}
): Promise<StoreAiResult> {
  const deps = opts.deps ?? (await defaultDeps())
  const timeoutMs = opts.timeoutMs ?? 8000
  const prev = previousPeriod(cur)
  const params = periodParams(cur, prev)
  const sql = storeAiSql(bucketFor(cur))
  const [stores, cp] = await Promise.all([deps.listStores(pool, opts.tenantId), pool.query(DB_KEY_SQL)])
  const seen = new Set<string>([String(cp.rows[0]?.key ?? '')])
  const out: StoreAiResult = { rows: [], features: [], read: 0, shared: 0, failed: [] }

  const readOne = async (s: StoreTarget) => {
    try {
      const key = String((await withTimeout(deps.query(s, DB_KEY_SQL, []), timeoutMs))[0]?.key ?? '')
      if (key && seen.has(key)) {
        out.shared++
        return
      }
      if (key) seen.add(key)
      const [rows, features] = await Promise.all([
        withTimeout(deps.query(s, sql, params), timeoutMs),
        withTimeout(deps.query(s, STORE_AI_FEATURE_SQL, [cur.from, cur.to]), timeoutMs),
      ])
      out.read++
      for (const r of rows)
        out.rows.push({
          tenant_id: s.id,
          provider: String(r.provider ?? 'unknown'),
          cur: r.cur === true,
          bucket: r.bucket == null ? null : String(r.bucket),
          calls: num(r.calls),
          cost: round2(num(r.cost)),
        })
      for (const r of features)
        out.features!.push({ tenant_id: s.id, provider: String(r.provider ?? 'unknown'), feature: String(r.feature ?? ''), calls: num(r.calls), cost: round2(num(r.cost)) })
    } catch (err: any) {
      out.failed.push({ slug: s.slug, error: err?.message || 'could not read' })
    }
  }

  const queue = [...stores]
  const workers = Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 4, queue.length)) }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) await readOne(s)
  })
  await Promise.all(workers)
  return out
}
