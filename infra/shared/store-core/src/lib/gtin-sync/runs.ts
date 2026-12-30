import { query, queryOne } from '@/lib/shared/db'
import { emptyTally, makeDeps, processUnit, type Tally } from './process'
import { countUnits, fetchUnits } from './units'
import { BarcodeError, type RunRow } from './types'

// The sync job (B.5): runs are rows, a cron worker takes the oldest active one and works through it from its cursor.

const BATCH = 10
const MAX_UNITS = 100
const MAX_MS = 240_000
const STALE = `interval '5 minutes'`

export function runOf(r: any): RunRow {
  return {
    id: r.id,
    mode: r.mode,
    brandId: r.brand_id ?? null,
    productId: r.product_id ?? null,
    status: r.status,
    cursor: r.cursor ?? null,
    total: r.total,
    processed: r.processed,
    counts: r.counts ?? {},
    samples: r.samples ?? [],
    error: r.error ?? null,
    heartbeatAt: r.heartbeat_at ? new Date(r.heartbeat_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
  }
}

export async function latestRun(): Promise<RunRow | null> {
  const r = await queryOne(`SELECT * FROM gtin_sync_runs ORDER BY created_at DESC LIMIT 1`)
  return r ? runOf(r) : null
}

/** Starts a run; only one may be queued or running per store (409). */
export async function startRun(o: { mode: 'dry_run' | 'apply'; brandId?: string | null; productId?: string | null; by: string | null }): Promise<RunRow> {
  if (o.mode !== 'dry_run' && o.mode !== 'apply') throw new BarcodeError('mode must be dry_run or apply')
  const total = await countUnits({ brandId: o.brandId, productId: o.productId })
  const r = await queryOne(
    `INSERT INTO gtin_sync_runs (mode, brand_id, product_id, total, started_by)
     SELECT $1, $2, $3, $4, $5 WHERE NOT EXISTS (SELECT 1 FROM gtin_sync_runs WHERE status IN ('queued', 'running'))
     RETURNING *`,
    [o.mode, o.brandId ?? null, o.productId ?? null, total, o.by]
  )
  if (!r) throw new BarcodeError('A barcode run is already queued or running.', 409)
  return runOf(r)
}

export async function pauseResume(runId: string, action: 'pause' | 'resume'): Promise<RunRow> {
  const r =
    action === 'pause'
      ? await queryOne(`UPDATE gtin_sync_runs SET status = 'paused' WHERE id = $1 AND status IN ('queued', 'running') RETURNING *`, [runId])
      : await queryOne(
          `UPDATE gtin_sync_runs SET status = 'queued' WHERE id = $1 AND status = 'paused'
             AND NOT EXISTS (SELECT 1 FROM gtin_sync_runs o WHERE o.id <> $1 AND o.status IN ('queued', 'running')) RETURNING *`,
          [runId]
        )
  if (!r) throw new BarcodeError(action === 'pause' ? 'Only a queued or running run can be paused.' : 'That run cannot be resumed now.', 409)
  return runOf(r)
}

/** Takes the oldest queued run, or a running one whose heartbeat went quiet; the row lock keeps two workers off it. */
async function claim(): Promise<RunRow | null> {
  const r = await queryOne(
    `UPDATE gtin_sync_runs SET status = 'running', heartbeat_at = now()
      WHERE id = (SELECT id FROM gtin_sync_runs
                   WHERE status = 'queued' OR (status = 'running' AND (heartbeat_at IS NULL OR heartbeat_at < now() - ${STALE}))
                   ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING *`
  )
  return r ? runOf(r) : null
}

async function progress(run: RunRow, t: Tally, cursor: string | null, n: number): Promise<boolean> {
  const r = await query(
    `UPDATE gtin_sync_runs SET cursor = $2, processed = processed + $3, counts = $4::jsonb, samples = $5::jsonb, heartbeat_at = now()
      WHERE id = $1 AND status = 'running'`,
    [run.id, cursor, n, JSON.stringify(t.counts), JSON.stringify(t.samples)]
  )
  return (r.rowCount ?? 0) > 0
}

/** One cron tick: up to 100 units or about 4 minutes of the store's active run. */
export async function runTick(): Promise<{ skipped: 'idle' } | { runId: string; processed: number; done: boolean }> {
  const run = await claim()
  if (!run) return { skipped: 'idle' }
  const t: Tally = { counts: run.counts, samples: run.samples }
  const d = makeDeps()
  const deadline = Date.now() + MAX_MS
  let cursor = run.cursor
  let handled = 0
  let done = false
  let paused = false
  let failure: string | null = null
  try {
    while (handled < MAX_UNITS && Date.now() < deadline && !done && !paused) {
      const batch = await fetchUnits({ brandId: run.brandId, productId: run.productId, after: cursor, limit: Math.min(BATCH, MAX_UNITS - handled) })
      if (!batch.length) {
        done = true
        break
      }
      let n = 0
      for (const u of batch) {
        if (Date.now() >= deadline) break
        await processUnit(u, run.mode, run.id, d, t)
        cursor = u.key
        n++
      }
      handled += n
      if (!(await progress(run, t, cursor, n))) paused = true
    }
  } catch (e: any) {
    failure = String(e?.message ?? e).slice(0, 300)
    await progress(run, t, cursor, 0).catch(() => false)
  }
  if (failure) await query(`UPDATE gtin_sync_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1 AND status = 'running'`, [run.id, failure])
  else if (done) await query(`UPDATE gtin_sync_runs SET status = 'done', finished_at = now(), heartbeat_at = now() WHERE id = $1 AND status = 'running'`, [run.id])
  else if (!paused) await query(`UPDATE gtin_sync_runs SET status = 'queued' WHERE id = $1 AND status = 'running'`, [run.id])
  return { runId: run.id, processed: handled, done }
}

/** "Find on Amazon" for a small product: matched now, in apply mode, no run row. */
export async function matchNow(productId: string): Promise<Tally> {
  const units = await fetchUnits({ productId, limit: 100 })
  const t = emptyTally()
  const d = makeDeps()
  for (const u of units) await processUnit(u, 'apply', null, d, t)
  return t
}
