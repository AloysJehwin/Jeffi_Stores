import type { Pool } from 'pg'
import { usdInr } from '@jeffi/pricing'
import { controlPlanePool } from '@/lib/tenant-registry'
import { loadUsdInr } from '@/lib/billing/fx'
import { COST_CATEGORIES, type CostFetcher, type CostRow, type CostSource, type FetchRange } from './types'

// Pulls each configured bill source for a range of UTC days and replaces that source's platform_costs rows for those
// days in one transaction, so a revised bill (Cost Explorer and the Anthropic analytics revise for days) lands. One
// source failing doesn't stop the others; each run is recorded in platform_cost_syncs.

export interface SyncResult {
  source: CostSource
  ok: boolean
  /** Why it didn't run (not configured). */
  skipped?: string
  error?: string
  rows: number
  /** Rows dropped as malformed (bad day, amount or category). */
  dropped: number
  amount_inr: number
  range: FetchRange
}

const DAY = 86_400_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d

/** The last 35 UTC days up to yesterday: wide enough for late revisions, small enough for one call per source. */
export function defaultRange(now = new Date(), days = 35): FetchRange {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return { from: new Date(today - days * DAY).toISOString().slice(0, 10), to: new Date(today - DAY).toISOString().slice(0, 10) }
}

/** Currency → INR at the live rate (INR is 1). */
export function fxRate(currency: string, usd: number): number {
  const c = currency.toUpperCase()
  if (c === 'INR') return 1
  if (c === 'USD') return usd
  throw new Error(`Unsupported bill currency ${c}`)
}

/** Rows a fetcher returned, checked: in range, finite amount, known category; stores that don't exist become null. */
export async function cleanRows(pool: Pick<Pool, 'query'>, rows: CostRow[], range: FetchRange) {
  const ok = rows.filter(
    r =>
      isDay(r.day) &&
      r.day >= range.from &&
      r.day <= range.to &&
      Number.isFinite(r.amount) &&
      COST_CATEGORIES.includes(r.category) &&
      typeof r.currency === 'string' &&
      ['INR', 'USD'].includes(r.currency.toUpperCase()) &&
      !!r.provider
  )
  const ids = [...new Set(ok.map(r => r.tenantId).filter((t): t is string => !!t && UUID.test(t)))]
  const known = ids.length
    ? new Set((await pool.query(`SELECT id::text AS id FROM tenants WHERE id = ANY($1::uuid[])`, [ids])).rows.map(r => String(r.id)))
    : new Set<string>()
  return {
    rows: ok.map(r => ({ ...r, currency: r.currency.toUpperCase(), tenantId: r.tenantId && known.has(r.tenantId) ? r.tenantId : null })),
    dropped: rows.length - ok.length,
  }
}

/** Replaces `source`'s rows for the days in `range` with `rows`, in one transaction. */
export async function replaceRows(pool: Pool, source: CostSource, range: FetchRange, rows: (CostRow & { tenantId: string | null })[], usd: number) {
  const fx = rows.map(r => fxRate(r.currency, usd))
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`DELETE FROM platform_costs WHERE source = $1 AND day BETWEEN $2::date AND $3::date`, [source, range.from, range.to])
    if (rows.length)
      await client.query(
        `INSERT INTO platform_costs (source, provider, service, category, tenant_id, day, amount, currency, fx_rate, amount_inr, ref, note)
         SELECT $1, u.* FROM unnest($2::text[], $3::text[], $4::text[], $5::uuid[], $6::date[], $7::numeric[], $8::text[], $9::numeric[], $10::numeric[], $11::text[], $12::text[]) AS u`,
        [
          source,
          rows.map(r => r.provider.slice(0, 32)),
          rows.map(r => (r.service || '').slice(0, 160)),
          rows.map(r => r.category),
          rows.map(r => r.tenantId),
          rows.map(r => r.day),
          rows.map(r => round(r.amount, 6)),
          rows.map(r => r.currency),
          fx.map(f => round(f, 6)),
          rows.map((r, i) => round(r.amount * fx[i], 4)),
          rows.map(r => (r.ref || '').slice(0, 160)),
          rows.map(r => r.note ?? null),
        ]
      )
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
  return round(rows.reduce((n, r, i) => n + r.amount * fx[i], 0), 2)
}

async function record(pool: Pool, r: SyncResult) {
  await pool.query(
    `INSERT INTO platform_cost_syncs (source, last_run_at, last_ok_at, last_error, rows, range_from, range_to, amount_inr)
     VALUES ($1, now(), CASE WHEN $2 THEN now() END, $3, $4, $5, $6, $7)
     ON CONFLICT (source) DO UPDATE SET
       last_run_at = now(),
       last_ok_at = CASE WHEN $2 THEN now() ELSE platform_cost_syncs.last_ok_at END,
       last_error = $3,
       rows = CASE WHEN $2 THEN $4 ELSE platform_cost_syncs.rows END,
       range_from = CASE WHEN $2 THEN $5::date ELSE platform_cost_syncs.range_from END,
       range_to = CASE WHEN $2 THEN $6::date ELSE platform_cost_syncs.range_to END,
       amount_inr = CASE WHEN $2 THEN $7 ELSE platform_cost_syncs.amount_inr END`,
    [r.source, r.ok, r.error ?? null, r.rows, r.range.from, r.range.to, r.amount_inr]
  )
}

/** Syncs every configured source (or the ones named) for `range` (default: the last 35 days to yesterday). */
export async function syncCosts(
  opts: { sources?: CostSource[]; range?: FetchRange; pool?: Pool; fetchers?: CostFetcher[]; usdInr?: number } = {}
): Promise<SyncResult[]> {
  const pool = opts.pool ?? controlPlanePool()
  const range = opts.range ?? defaultRange()
  const fetchers = opts.fetchers ?? (await import('./sources')).COST_FETCHERS
  const usd = opts.usdInr ?? (await loadUsdInr().then(f => f.rate, () => usdInr()))
  const out: SyncResult[] = []
  for (const f of fetchers.filter(x => !opts.sources || opts.sources.includes(x.source))) {
    const base: SyncResult = { source: f.source, ok: false, rows: 0, dropped: 0, amount_inr: 0, range }
    const status = f.status()
    if (!status.configured) {
      out.push({ ...base, skipped: `Not set up: ${status.missing.join(', ') || 'missing settings'}` })
      continue
    }
    if (status.podOnly) {
      out.push({ ...base, skipped: 'Signs in with the controller pod’s identity, so it syncs in production only' })
      continue
    }
    let result: SyncResult
    try {
      const fetched = await f.fetch(range, { pool })
      const { rows, dropped } = await cleanRows(pool, fetched, range)
      const amount = await replaceRows(pool, f.source, range, rows, usd)
      result = { ...base, ok: true, rows: rows.length, dropped, amount_inr: amount }
    } catch (err: any) {
      result = { ...base, error: String(err?.message || err || 'sync failed').slice(0, 500) }
    }
    await record(pool, result).catch(err => console.error('[costs] could not record the sync', f.source, err))
    out.push(result)
  }
  return out
}
