import type { Pool } from 'pg'
import { bucketFor, previousPeriod, type Bucket, type Period } from '@/lib/overview/period'
import { PLATFORM_TENANT_ID, inIst, istBucket, periodParams } from './ecom-platform'
import { DB_KEY_SQL, type StoreAiDeps, type StoreTarget } from './profitability-store-ai'

// AI calls logged in the stores' own databases, for Spend. ai_usage is a tenant-set table with no tenant_id: the
// flagship database's rows are read by loadTenantSpend, and this reads every active store with a database of its own.
// A database that is the control plane's or an earlier store's is skipped (counted once); a store that can't be read
// is reported, not guessed.

export interface StoreSpendRow {
  tenant_id: string
  provider: string
  capability: string
  feature: string
  cur: boolean
  bucket: string | null
  calls: number
  cost: number
}

export interface StoreSpendResult {
  rows: StoreSpendRow[]
  read: number
  shared: number
  failed: { slug: string; error: string }[]
}

const curBucket = (expr: string, bucket: Bucket) => `${inIst(expr, 1, 2)} AS cur, CASE WHEN ${inIst(expr, 1, 2)} THEN ${istBucket(expr, bucket)}::text END AS bucket`
const either = (expr: string) => `(${inIst(expr, 1, 2)} OR ${inIst(expr, 3, 4)})`

/** The AI rows' SQL: by provider, capability and feature, both periods, current-period buckets. */
export const aiRowsSql = (bucket: Bucket, attributed: boolean) =>
  attributed
    ? `WITH w AS (
         SELECT DISTINCT ON (wl.external_ref) wl.external_ref, wl.tenant_id
         FROM wallet_ledger wl
         WHERE wl.external_ref IS NOT NULL AND COALESCE(wl.category, wl.entry_type) = 'ai' AND wl.occurred_at >= (($3::date - 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
         ORDER BY wl.external_ref, wl.occurred_at)
       SELECT COALESCE(w.tenant_id::text, '${PLATFORM_TENANT_ID}') AS tenant_id, u.provider, u.capability, u.feature, ${curBucket('u.created_at', bucket)},
              count(*)::int AS calls, COALESCE(SUM(u.cost_inr), 0)::numeric AS cost
       FROM ai_usage u LEFT JOIN w ON w.external_ref = u.wallet_ref
       WHERE ${either('u.created_at')}
       GROUP BY 1, 2, 3, 4, 5, 6`
    : `SELECT u.provider, u.capability, u.feature, ${curBucket('u.created_at', bucket)},
              count(*)::int AS calls, COALESCE(SUM(u.cost_inr), 0)::numeric AS cost
       FROM ai_usage u
       WHERE ${either('u.created_at')}
       GROUP BY 1, 2, 3, 4, 5`

export const EMPTY_STORE_SPEND: StoreSpendResult = { rows: [], read: 0, shared: 0, failed: [] }

async function defaultDeps(): Promise<StoreAiDeps> {
  const [{ lookupTenantContextById }, db] = await Promise.all([import('@/lib/tenant-registry'), import('@/lib/shared/db')])
  return {
    listStores: async pool =>
      (
        await pool.query(
          `SELECT t.id::text AS id, t.slug FROM tenants t JOIN tenant_infra i ON i.tenant_id = t.id
           WHERE t.status = 'active' AND i.rds_endpoint IS NOT NULL ORDER BY t.slug`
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

/** Every own-database store's AI calls for the period and the one before, a few stores at a time. */
export async function readStoreSpend(pool: Pool, cur: Period, opts: { deps?: StoreAiDeps; concurrency?: number; timeoutMs?: number } = {}): Promise<StoreSpendResult> {
  const deps = opts.deps ?? (await defaultDeps())
  const timeoutMs = opts.timeoutMs ?? 8000
  const params = periodParams(cur, previousPeriod(cur))
  const sql = aiRowsSql(bucketFor(cur), false)
  const [stores, cp] = await Promise.all([deps.listStores(pool), pool.query(DB_KEY_SQL)])
  const seen = new Set<string>([String(cp.rows[0]?.key ?? '')])
  const out: StoreSpendResult = { rows: [], read: 0, shared: 0, failed: [] }

  const readOne = async (s: StoreTarget) => {
    try {
      const key = String((await withTimeout(deps.query(s, DB_KEY_SQL, []), timeoutMs))[0]?.key ?? '')
      if (key && seen.has(key)) {
        out.shared++
        return
      }
      if (key) seen.add(key)
      const rows = await withTimeout(deps.query(s, sql, params), timeoutMs)
      out.read++
      for (const r of rows)
        out.rows.push({
          tenant_id: s.id,
          provider: String(r.provider ?? 'unknown'),
          capability: String(r.capability ?? 'text'),
          feature: String(r.feature ?? ''),
          cur: r.cur === true,
          bucket: r.bucket == null ? null : String(r.bucket),
          calls: Number(r.calls) || 0,
          cost: Number(r.cost) || 0,
        })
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
