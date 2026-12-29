import { getTranslations } from 'next-intl/server'
import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '@/lib/shared/db'
import { recordDirectRevision } from '@/lib/admin/entity-revisions'
import { categoryContentOf } from '@/lib/catalog/category-draft'
import { brandContentOf } from '@/lib/catalog/brand-draft'
import { FORCED_STOCK_SYNC } from '@/lib/catalog/stock-controls'
import type { Actor } from '@/lib/catalog/controls-log'
import { stockFollowsInventory } from '@/lib/orders/placement'
import { taxonomyOp } from '@admin/app/(admin)/admin/controls/_components/taxonomy-operations'
import { OpValueError } from './bulk-ops'
import { applyProductOp, isProductOp, productChangedCount, restoreProductUnit, unitLabel, type OpResult } from './product-ops'
import { applyTaxonomyOp, restoreTaxonomyUnit, switchOwn, switchSlice, taxonomyChangedCount } from './taxonomy-ops'
import { applyImageOp, forgetStaged, type ImageOptions } from './image-op'

// Every Controls run is a job on its own log row (controls_operation_log). The row is queued at once; the request's
// after() and the controls-jobs cron work it a slice at a time, each slice in one transaction with its before-snapshot
// and its progress, so a restart resumes where the last slice ended. A unique index keeps one job queued or running
// per store; a rollback is a job of its own that writes the snapshot back in reverse.

export type Target = 'products' | 'categories' | 'brands'
type Job = {
  id: string
  operation: string
  target: Target
  options: any
  product_ids: string[]
  processed: number
  is_rollback: boolean
  rollback_of: string | null
  applied_by: string | null
  admin_id: string | null
}
type Unit = { kind: string; row: any }
/** A slice's change; `done` says how many of its items it finished, when that is not all of them (a switch's steps). */
type Step = OpResult & { done?: number }
type Label = { id: string | null; name: string | null }
/** A rollback slice: the rows it left as they are because they were changed since (the first ones by name). */
type Kept = { changed: Label[]; count: number }

export class ControlsBusyError extends Error {}
export class JobStartError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}
/** Another runner took the job over (a stalled one picked up again): this one stops. */
class LostClaim extends Error {}

const SLICE = 100
const STALE = `interval '2 minutes'`
const SNAPSHOT_KEYS = ['products', 'variants', 'subs', 'variantUnits', 'productImages', 'categories', 'brands']
const ACTIVE = `status IN ('queued', 'running')`

export async function jobBusy(): Promise<boolean> {
  return !!(await queryOne(`SELECT 1 FROM controls_operation_log WHERE ${ACTIVE} LIMIT 1`))
}

const busyOr = (e: any) => (e?.code === '23505' ? new ControlsBusyError() : e)

/** Queues a run. `options.input` is the value as sent; `value` is what History shows. */
export async function startJob(j: { operation: string; target: Target; value: unknown; options: Record<string, unknown>; ids: string[]; actor: Actor }): Promise<string> {
  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO controls_operation_log (operation, target, status, product_ids, value, options, snapshot, applied_by, admin_id, product_count, total)
       VALUES ($1, $2, 'queued', $3, $4, $5, '{}'::jsonb, $6, $7, $8, $8) RETURNING id`,
      [j.operation, j.target, j.ids, JSON.stringify(j.value ?? null), JSON.stringify(j.options), j.actor.email ?? null, j.actor.adminId ?? null, j.ids.length]
    )
    return row!.id
  } catch (e) {
    throw busyOr(e)
  }
}

/** The rows to write back, newest first: a row captured twice gets its oldest value last. Old entries kept a bare array of products. */
export function snapshotUnits(snapshot: unknown): Unit[] {
  if (Array.isArray(snapshot)) return snapshot.map(row => ({ kind: 'products', row })).reverse()
  if (!snapshot || typeof snapshot !== 'object') return []
  const s = snapshot as Record<string, unknown>
  return SNAPSHOT_KEYS.flatMap(kind => (Array.isArray(s[kind]) ? (s[kind] as unknown[]).map(row => ({ kind, row })) : [])).reverse()
}

const restorable = (target: Target, operation: string) =>
  target === 'products'
    ? isProductOp(operation) || operation === 'set_images' || operation === FORCED_STOCK_SYNC
    : !!taxonomyOp(target, operation)

/** Queues the rollback of a finished entry. */
export async function startRollback(logId: string, actor: Actor): Promise<{ id: string; total: number }> {
  const t = await getTranslations('admin.core')
  const log = await queryOne<{
    id: string
    operation: string
    target: Target
    status: string
    snapshot: unknown
    rolled_back_at: string | null
    is_rollback: boolean
    product_ids: string[]
  }>(`SELECT id, operation, target, status, snapshot, rolled_back_at, is_rollback, product_ids FROM controls_operation_log WHERE id = $1`, [logId])
  if (!log) throw new JobStartError(t('api.controls.logNotFound'), 404)
  if (log.is_rollback) throw new JobStartError(t('api.controls.cannotRollbackRollback'), 409)
  if (log.rolled_back_at) throw new JobStartError(t('api.controls.alreadyRolledBack'), 409)
  if (log.status === 'queued' || log.status === 'running') throw new JobStartError(t('api.controls.jobs.notFinished'), 409)
  const units = snapshotUnits(log.snapshot)
  if (!units.length) throw new JobStartError(t('api.controls.noSnapshot'), 409)
  if (!restorable(log.target, log.operation)) throw new JobStartError(t('api.controls.rollbackUnsupported', { operation: log.operation }), 409)
  // Orders that go straight to processing with stock checks need every product's stock sync on.
  if (units.some(u => u.kind === 'products' && u.row?.before?.inventory_sync === false) && (await stockFollowsInventory()))
    throw new JobStartError(t('api.controls.bulk.syncRequired'), 409)
  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO controls_operation_log (operation, target, status, product_ids, value, snapshot, applied_by, admin_id, product_count, total, is_rollback, rollback_of)
       VALUES ($1, $2, 'queued', $3, NULL, '{}'::jsonb, $4, $5, $6, $7, true, $8) RETURNING id`,
      [log.operation, log.target, log.product_ids, actor.email ?? null, actor.adminId ?? null, log.product_ids.length, units.length, log.id]
    )
    return { id: row!.id, total: units.length }
  } catch (e) {
    throw busyOr(e)
  }
}

async function claim(): Promise<Job | null> {
  return queryOne<Job>(
    `UPDATE controls_operation_log SET status = 'running', heartbeat_at = NOW()
      WHERE id = (SELECT id FROM controls_operation_log
                   WHERE status = 'queued' OR (status = 'running' AND (heartbeat_at IS NULL OR heartbeat_at < NOW() - ${STALE}))
                   ORDER BY applied_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, operation, target, options, product_ids, processed, is_rollback, rollback_of, applied_by, admin_id`
  )
}

// Each slice first locks the job row: a runner whose claim was taken over stops before it writes anything.
async function hold(client: PoolClient, job: Job): Promise<void> {
  const r = await client.query(`SELECT processed, status FROM controls_operation_log WHERE id = $1 FOR UPDATE`, [job.id])
  if (r.rows[0]?.status !== 'running' || r.rows[0].processed !== job.processed) throw new LostClaim()
}

// Per key, the slice's rows after those already kept.
const MERGE = `(SELECT COALESCE(jsonb_object_agg(k, COALESCE(snapshot->k, '[]'::jsonb) || COALESCE($3::jsonb->k, '[]'::jsonb)), '{}'::jsonb)
                  FROM jsonb_object_keys(COALESCE(snapshot, '{}'::jsonb) || $3::jsonb) AS k)`

type Revision = { type: 'category' | 'brand'; id: string; before: Record<string, unknown>; after: Record<string, unknown> }

async function rowsOf(client: PoolClient, target: Target, ids: string[]): Promise<Map<string, any>> {
  if (target === 'products' || !ids.length) return new Map()
  const r = await client.query(`SELECT * FROM ${target} WHERE id = ANY($1::uuid[])`, [ids])
  return new Map(r.rows.map(row => [row.id, row]))
}

// Drafts open on a category or brand see the change when they publish, as after an edit on its page.
function revisionsOf(target: Target, before: Map<string, any>, after: Map<string, any>): Revision[] {
  const content = target === 'categories' ? categoryContentOf : brandContentOf
  const type = target === 'categories' ? 'category' : 'brand'
  return [...before].flatMap(([id, b]) => {
    const a = after.get(id)
    if (!a) return []
    const r = { type, id, before: content(b), after: content(a) } as Revision
    return JSON.stringify(r.before) === JSON.stringify(r.after) ? [] : [r]
  })
}

async function apply(client: PoolClient, job: Job, ids: string[]): Promise<OpResult> {
  const input = job.options?.input
  if (job.target !== 'products') return applyTaxonomyOp(client, job.target, job.operation, input, ids)
  if (job.operation === 'set_images') return applyImageOp(client, job.options as ImageOptions, ids)
  return applyProductOp(client, job.operation, input, ids, { inheritToVariants: job.options?.inherit_to_variants !== false })
}

// A category or brand switched on or off: the row first, then its products a slice at a time, an item finished once
// none is left. The row's entry in the snapshot keeps the marks its products carry, so a run that resumes goes on.
async function switchStep(client: PoolClient, job: Job, id: string): Promise<Step> {
  const input = job.options?.input
  const target = job.target as 'categories' | 'brands'
  const own = (
    await client.query(
      `SELECT e->'marks' AS marks FROM controls_operation_log l,
              jsonb_array_elements(CASE WHEN jsonb_typeof(l.snapshot->$2::text) = 'array' THEN l.snapshot->$2::text ELSE '[]'::jsonb END) AS e
        WHERE l.id = $1 AND e->>'id' = $3 AND e ? 'marks'`,
      [job.id, target, id]
    )
  ).rows[0]
  if (own) return switchSlice(client, target, id, input, own.marks, SLICE)
  const r = await switchOwn(client, target, id, input)
  return r ? { ...r, done: 0 } : { updated: 0, snapshot: {}, logValue: input, done: 1 }
}

const LISTED = 50

async function restore(client: PoolClient, job: Job, operation: string, units: Unit[]): Promise<Kept> {
  const kept: Kept = { changed: [], count: 0 }
  for (const u of units) {
    const r = job.target === 'products' ? await restoreProductUnit(client, operation, u as any) : await restoreTaxonomyUnit(client, u)
    if (!r) {
      const t = await getTranslations('admin.core')
      throw new OpValueError(t('api.controls.rollbackUnsupported', { operation }))
    }
    if (r !== 'changed') continue
    kept.count++
    if (kept.changed.length < LISTED)
      kept.changed.push(job.target === 'products' ? await unitLabel(client, u as any) : { id: u.row?.id ?? null, name: u.row?.name || null })
  }
  return kept
}

// The rows a rollback left as they are: counted, the first 50 by name.
const KEEP = `UPDATE controls_operation_log SET processed = processed + $2, changed_count = changed_count + $3,
       changed_since = (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (SELECT x FROM jsonb_array_elements(changed_since || $4::jsonb) AS x LIMIT ${LISTED}) k),
       heartbeat_at = NOW() WHERE id = $1`

/** One slice in one transaction: the change, its snapshot and the progress, or nothing. */
async function runSlice<T>(job: Job, items: T[], work: (client: PoolClient, items: T[]) => Promise<Step | Kept | null>, ids: (items: T[]) => string[]) {
  const revisions: Revision[] = []
  let done = items.length
  await withTransaction(async client => {
    await hold(client, job)
    const before = await rowsOf(client, job.target, ids(items))
    const out = await work(client, items)
    if (before.size) revisions.push(...revisionsOf(job.target, before, await rowsOf(client, job.target, ids(items))))
    const r = out && 'snapshot' in out ? out : null
    const kept = out && 'count' in out && out.count ? out : null
    done = r?.done ?? items.length
    await client.query(
      r
        ? `UPDATE controls_operation_log SET processed = processed + $2, snapshot = ${MERGE}, value = $4::jsonb, heartbeat_at = NOW() WHERE id = $1`
        : kept
          ? KEEP
          : `UPDATE controls_operation_log SET processed = processed + $2, heartbeat_at = NOW() WHERE id = $1`,
      r
        ? [job.id, done, JSON.stringify(r.snapshot), JSON.stringify(r.logValue ?? null)]
        : kept
          ? [job.id, items.length, kept.count, JSON.stringify(kept.changed)]
          : [job.id, items.length]
    )
  })
  job.processed += done
  for (const r of revisions) await recordDirectRevision({ ...r, actorAdminId: job.admin_id })
}

const reasonOf = (e: unknown) => String((e as Error)?.message || e || 'Failed').slice(0, 300)

async function recordFailure(job: Job, item: { id: string | null; name: string | null }, reason: string): Promise<void> {
  const r = await query(
    `UPDATE controls_operation_log
        SET processed = processed + 1, failed_count = failed_count + 1, heartbeat_at = NOW(),
            failures = CASE WHEN jsonb_array_length(failures) < 50
                            THEN failures || jsonb_build_array(jsonb_build_object('id', $2::text, 'name', $3::text, 'reason', $4::text))
                            ELSE failures END
      WHERE id = $1 AND processed = $5 AND status = 'running'`,
    [job.id, item.id, item.name, reason, job.processed]
  )
  if (!r.rowCount) throw new LostClaim()
  job.processed++
}

// A slice that fails is tried again one item at a time; an item that still fails is recorded with its reason and the
// job goes on. A value the operation can't take stops the job.
async function runItems<T>(
  job: Job,
  items: T[],
  work: (client: PoolClient, items: T[]) => Promise<Step | Kept | null>,
  ids: (items: T[]) => string[],
  label: (item: T) => Promise<{ id: string | null; name: string | null }>
): Promise<void> {
  try {
    return await runSlice(job, items, work, ids)
  } catch (e) {
    if (e instanceof LostClaim || e instanceof OpValueError) throw e
    if (items.length === 1) return recordFailure(job, await label(items[0]), reasonOf(e))
  }
  for (const item of items) {
    try {
      await runSlice(job, [item], work, ids)
    } catch (e) {
      if (e instanceof LostClaim || e instanceof OpValueError) throw e
      await recordFailure(job, await label(item), reasonOf(e))
    }
  }
}

async function nameOf(target: Target, id: string): Promise<string | null> {
  return (await queryOne<{ name: string }>(`SELECT name FROM ${target} WHERE id = $1::uuid`, [id]).catch(() => null))?.name ?? null
}

async function finish(job: Job, error: string | null): Promise<void> {
  await withTransaction(async client => {
    const r = await client.query(
      `UPDATE controls_operation_log
          SET status = CASE WHEN $2::text IS NULL AND failed_count = 0 THEN 'done' WHEN processed > failed_count THEN 'partial' ELSE 'failed' END,
              error = $2, finished_at = NOW(), heartbeat_at = NOW()
        WHERE id = $1 AND status = 'running'
        RETURNING status`,
      [job.id, error]
    )
    // Only a complete rollback closes its entry; after a partial one the entry can be rolled back again.
    if (r.rows[0]?.status === 'done' && job.is_rollback && job.rollback_of)
      await client.query(`UPDATE controls_operation_log SET rolled_back_at = NOW(), rolled_back_by = $2 WHERE id = $1`, [job.rollback_of, job.applied_by])
  })
  if (job.options?.upload?.key) forgetStaged(job.options.upload.key)
}

// Out of time: the job waits for the next tick, which picks it up at once.
async function requeue(job: Job): Promise<'paused'> {
  await query(`UPDATE controls_operation_log SET status = 'queued' WHERE id = $1 AND status = 'running' AND processed = $2`, [job.id, job.processed])
  return 'paused'
}

const sliceSize = (job: Job) => (job.operation === 'set_images' && !job.is_rollback ? 1 : SLICE)
const stepwise = (job: Job) => job.target !== 'products' && job.operation === 'set_active'

/** Works on this store's job until it ends or the time is up. */
async function work(job: Job, deadline: number): Promise<'finished' | 'paused' | 'lost'> {
  try {
    if (job.is_rollback) {
      const original = await queryOne<{ operation: string; snapshot: unknown }>(`SELECT operation, snapshot FROM controls_operation_log WHERE id = $1`, [
        job.rollback_of,
      ])
      const units = snapshotUnits(original?.snapshot)
      const restoreAll = (client: PoolClient, part: Unit[]) => restore(client, job, original!.operation, part)
      while (job.processed < units.length) {
        if (Date.now() > deadline) return requeue(job)
        await runItems(
          job,
          units.slice(job.processed, job.processed + sliceSize(job)),
          restoreAll,
          part => part.filter(u => u.kind === job.target).map(u => u.row.id),
          async u => ({ id: u.row?.id ?? u.row?.product_id ?? u.row?.variant_id ?? null, name: u.row?.name || null })
        )
      }
    } else {
      while (job.processed < job.product_ids.length) {
        if (Date.now() > deadline) return requeue(job)
        await runItems(
          job,
          job.product_ids.slice(job.processed, job.processed + (stepwise(job) ? 1 : sliceSize(job))),
          (client, ids) => (stepwise(job) ? switchStep(client, job, ids[0]) : apply(client, job, ids)),
          ids => ids,
          async id => ({ id, name: await nameOf(job.target, id) })
        )
      }
    }
    await finish(job, null)
  } catch (e) {
    if (e instanceof LostClaim) return 'lost'
    console.error('[controls] job stopped', job.id, e)
    const t = await getTranslations('admin.core').catch(() => null)
    await finish(job, e instanceof OpValueError ? e.message : (t?.('api.controls.operationFailed') ?? 'Operation failed')).catch(() => {})
  }
  return 'finished'
}

// Entries since 29 Dec 2026 keep what the change wrote (`after`, or the picture it made): older ones can't tell.
const FRESH = `EXISTS (SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(snapshot) = 'object' THEN snapshot ELSE '{}'::jsonb END) AS kv,
                      jsonb_array_elements(CASE WHEN jsonb_typeof(kv.value) = 'array' THEN kv.value ELSE '[]'::jsonb END) AS e
                WHERE e ? 'after' OR e ? 'made')`

/** Before a rollback: how many rows it would leave as they are, or `legacy` when the entry can't tell and later changes are overwritten. */
export async function rollbackCheck(logId: string): Promise<{ changed: number; legacy: boolean } | null> {
  const log = await queryOne<{ operation: string; target: Target; fresh: boolean }>(
    `SELECT operation, target, ${FRESH} AS fresh FROM controls_operation_log WHERE id = $1`,
    [logId]
  )
  if (!log) return null
  if (!log.fresh) return { changed: 0, legacy: true }
  const db = { query }
  const changed = log.target === 'products' ? await productChangedCount(db, logId, log.operation) : await taxonomyChangedCount(db, logId)
  return { changed, legacy: false }
}

/** Runs the store's queued job (or a stalled one) for up to budgetMs. The cron calls it every minute. */
export async function runTick(budgetMs: number): Promise<{ job: string | null; state?: string }> {
  const deadline = Date.now() + budgetMs
  const job = await claim()
  if (!job) return { job: null }
  return { job: job.id, state: await work(job, deadline) }
}
