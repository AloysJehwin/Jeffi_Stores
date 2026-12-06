// Queueing: which (entity, id, field, language) rows need a translation after a source changes.
import type { Locale } from '@jeffi/i18n'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { CONTENT_ENTITY_NAMES, contentEntity, hasDynamicFields, idColumnOf, queuedFields, type ContentEntityName } from './registry'
import { detectScriptLocale } from './language'
import { entityTargets, getContentLocales, loadSources, sourceHash, type SourceRow } from './source'
import { reuseTranslations } from './memory'

export type TranslationStatus = 'pending' | 'ready' | 'stale' | 'failed'
export type TranslationOrigin = 'machine' | 'human'

export type ExistingRow = {
  id: string
  entity_id: string
  field: string
  locale: string
  origin: TranslationOrigin
  status: TranslationStatus
  source_hash: string | null
}

export type QueuePlan = {
  insert: { entityId: string; field: string; locale: string }[]
  /** Machine rows whose source changed: back to pending. */
  requeue: string[]
  /** Human rows whose source changed: flagged, never overwritten. */
  stale: string[]
  /** Stale human rows whose source is back to what they were written from. */
  restore: string[]
  /** Machine rows whose source is now empty. */
  remove: string[]
}

const keyOf = (entityId: string, field: string, locale: string) => `${entityId}\u0000${field}\u0000${locale}`

export function planQueue(input: {
  sources: SourceRow[]
  existing: ExistingRow[]
  fields: string[]
  targets: readonly Locale[]
  /** The language a row is written in (per-row-language entities): never translated into itself. */
  sourceLocale?: (source: SourceRow) => string | null
}): QueuePlan {
  const plan: QueuePlan = { insert: [], requeue: [], stale: [], restore: [], remove: [] }
  const existing = new Map(input.existing.map(r => [keyOf(r.entity_id, r.field, r.locale), r]))
  for (const source of input.sources) {
    const own = input.sourceLocale?.(source) ?? null
    for (const field of input.fields) {
      const text = source.values[field] ?? ''
      const hash = text ? sourceHash(text) : null
      for (const locale of input.targets) {
        const row = existing.get(keyOf(source.id, field, locale))
        if (locale === own) {
          if (row?.origin === 'machine') plan.remove.push(row.id)
          continue
        }
        if (!text) {
          if (row?.origin === 'machine') plan.remove.push(row.id)
          else if (row?.origin === 'human' && row.status !== 'stale') plan.stale.push(row.id)
          continue
        }
        if (!row) plan.insert.push({ entityId: source.id, field, locale })
        else if (row.origin === 'human') {
          if (row.source_hash === hash) {
            if (row.status === 'stale') plan.restore.push(row.id)
          } else if (row.status !== 'stale') plan.stale.push(row.id)
        }
        // A failed row keeps the hash it failed on, so touching the row again does not retry it forever.
        else if (row.status !== 'pending' && row.source_hash !== hash) plan.requeue.push(row.id)
      }
    }
  }
  return plan
}

async function applyPlan(entity: ContentEntityName, plan: QueuePlan): Promise<void> {
  if (plan.insert.length) {
    await query(
      `INSERT INTO content_translations (entity, entity_id, field, locale)
       SELECT $1, e, f, l FROM UNNEST($2::text[], $3::text[], $4::text[]) AS t(e, f, l)
       ON CONFLICT (entity, entity_id, field, locale) DO NOTHING`,
      [entity, plan.insert.map(r => r.entityId), plan.insert.map(r => r.field), plan.insert.map(r => r.locale)]
    )
  }
  if (plan.requeue.length) {
    await query(
      `UPDATE content_translations
          SET status = 'pending', queued_at = now(), attempts = 0, last_error = NULL, locked_until = NULL, updated_at = now()
        WHERE id = ANY($1::uuid[]) AND origin = 'machine'`,
      [plan.requeue]
    )
  }
  if (plan.stale.length) {
    await query(`UPDATE content_translations SET status = 'stale', updated_at = now() WHERE id = ANY($1::uuid[]) AND origin = 'human'`, [plan.stale])
  }
  if (plan.restore.length) {
    await query(`UPDATE content_translations SET status = 'ready', updated_at = now() WHERE id = ANY($1::uuid[]) AND origin = 'human'`, [plan.restore])
  }
  if (plan.remove.length) {
    await query(`DELETE FROM content_translations WHERE id = ANY($1::uuid[]) AND origin = 'machine'`, [plan.remove])
  }
}

const planSize = (p: QueuePlan) => p.insert.length + p.requeue.length

/** A record's fields now plus those it had: a field that is gone reads as empty (its machine rows go). */
export function dynamicFieldList(sources: SourceRow[], existing: Pick<ExistingRow, 'field'>[]): string[] {
  return [...new Set([...sources.flatMap(s => Object.keys(s.values)), ...existing.map(r => r.field)])]
}

/** Queues what changed for these ids. Returns how many rows now wait for a machine translation. */
export async function queueTranslations(entity: ContentEntityName, ids: readonly string[]): Promise<number> {
  const unique = [...new Set(ids.map(String))].filter(Boolean)
  if (!unique.length) return 0
  const targets = entityTargets(entity, await getContentLocales())
  if (!targets.length) return 0
  const [sources, existing] = await Promise.all([
    loadSources(entity, unique),
    queryMany<ExistingRow>(
      `SELECT id, entity_id, field, locale, origin, status, source_hash FROM content_translations
        WHERE entity = $1 AND entity_id = ANY($2::text[])`,
      [entity, unique]
    ),
  ])
  const sourceLocale = contentEntity(entity).perRowLanguage
    ? (s: SourceRow) => detectScriptLocale(Object.values(s.values).join(' '), targets)
    : undefined
  const fields = hasDynamicFields(entity) ? dynamicFieldList(sources, existing) : queuedFields(entity)
  const plan = planQueue({ sources, existing, fields, targets, sourceLocale })
  await applyPlan(entity, plan)
  if (!planSize(plan)) return 0
  // Text translated before (the same words on another layout or record) is copied instead of paid for again.
  const reused = await reuseTranslations(entity, sources, targets).catch(() => 0)
  return Math.max(planSize(plan) - reused, 0)
}

// Job state, one site_settings row. The cron_ prefix keeps job bookkeeping from voiding the settings cache.
export const JOB_STATE_KEY = 'cron_content_translation'

export type BackfillState = {
  status: 'running' | 'done'
  startedAt: string
  by: string | null
  estimateInr: number
  /** Last id queued per entity; absent = not started. */
  after: Partial<Record<ContentEntityName, string>>
  done: Partial<Record<ContentEntityName, boolean>>
}

export type JobState = {
  paused?: boolean
  /** Change sweep position per entity (ISO time of the newest change seen). */
  cursors?: Partial<Record<ContentEntityName, string>>
  backfill?: BackfillState
  /** Last clean-up of translations whose entity was deleted. */
  orphansAt?: string
}

export async function readJobState(): Promise<JobState> {
  const row = await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [JOB_STATE_KEY])
  try {
    const parsed = row?.value ? JSON.parse(row.value) : {}
    return parsed && typeof parsed === 'object' ? (parsed as JobState) : {}
  } catch {
    return {}
  }
}

export async function writeJobState(state: JobState): Promise<void> {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JOB_STATE_KEY, JSON.stringify(state)]
  )
}

/** A run's progress over the state as it is now: a pause or a new backfill started meanwhile wins. */
export function mergeRunState(fresh: JobState, run: JobState): JobState {
  const sameBackfill = fresh.backfill && run.backfill && fresh.backfill.startedAt === run.backfill.startedAt
  const backfill = sameBackfill
    ? { ...fresh.backfill!, after: run.backfill!.after, done: run.backfill!.done, status: run.backfill!.status }
    : fresh.backfill
  return { ...fresh, cursors: run.cursors ?? fresh.cursors, orphansAt: run.orphansAt ?? fresh.orphansAt, backfill }
}

const SWEEP_PAGE = 500

/**
 * Queues rows changed since the last sweep, for every writer that does not queue itself. The first sweep only sets
 * the cursor: existing content is the backfill's, which the owner starts after seeing its price.
 */
export async function sweepChanges(state: JobState): Promise<{ state: JobState; queued: number }> {
  const cursors = { ...(state.cursors ?? {}) }
  let queued = 0
  for (const entity of CONTENT_ENTITY_NAMES) {
    const def = contentEntity(entity)
    const since = cursors[entity]
    if (since && def.source?.all) {
      // No change column: re-plan every live id once the store translates this entity (a release can change a
      // template or add a policy); a store that never did gets them from the backfill.
      const known = await queryMany<{ id: string }>(`SELECT DISTINCT entity_id AS id FROM content_translations WHERE entity = $1`, [entity])
      const live = known.length ? await def.source.all().catch(() => [] as string[]) : []
      queued += await queueTranslations(entity, live)
      cursors[entity] = (await queryOne<{ now: string }>(`SELECT now()::text AS now`))?.now ?? new Date().toISOString()
      continue
    }
    if (!since) {
      const now = await queryOne<{ now: string }>(`SELECT now()::text AS now`)
      cursors[entity] = now?.now ?? new Date().toISOString()
      continue
    }
    const rows = await queryMany<{ id: string; changed: string }>(
      `SELECT "${idColumnOf(entity)}"::text AS id, "${def.changedColumn}"::text AS changed FROM ${def.table}
        WHERE "${def.changedColumn}" > $1::timestamptz AND (${def.liveWhere})
        ORDER BY "${def.changedColumn}" LIMIT ${SWEEP_PAGE}`,
      [since]
    )
    if (!rows.length) continue
    queued += await queueTranslations(entity, rows.map(r => r.id))
    cursors[entity] = rows[rows.length - 1].changed
  }
  return { state: { ...state, cursors }, queued }
}

const BACKFILL_PAGE = 500

/** One step of the backfill: queues the next page of live ids per entity. Resumable from the saved position. */
export async function backfillStep(state: JobState, pages = 2): Promise<{ state: JobState; queued: number }> {
  const backfill = state.backfill
  if (!backfill || backfill.status !== 'running') return { state, queued: 0 }
  const after = { ...backfill.after }
  const done = { ...backfill.done }
  let queued = 0
  for (const entity of CONTENT_ENTITY_NAMES) {
    if (done[entity]) continue
    const def = contentEntity(entity)
    if (def.source?.all) {
      queued += await queueTranslations(entity, await def.source.all())
      done[entity] = true
      continue
    }
    const idCol = idColumnOf(entity)
    for (let page = 0; page < pages; page++) {
      const rows = await queryMany<{ id: string }>(
        `SELECT "${idCol}"::text AS id FROM ${def.table}
          WHERE (${def.liveWhere}) AND "${idCol}"::text > $1
          ORDER BY "${idCol}"::text LIMIT ${BACKFILL_PAGE}`,
        [after[entity] ?? '']
      )
      if (rows.length) {
        queued += await queueTranslations(entity, rows.map(r => r.id))
        after[entity] = rows[rows.length - 1].id
      }
      if (rows.length < BACKFILL_PAGE) {
        done[entity] = true
        break
      }
    }
  }
  const finished = CONTENT_ENTITY_NAMES.every(e => done[e])
  return { state: { ...state, backfill: { ...backfill, after, done, status: finished ? 'done' : 'running' } }, queued }
}

/** Translations of entities that no longer exist. */
export async function removeOrphans(): Promise<number> {
  let removed = 0
  for (const entity of CONTENT_ENTITY_NAMES) {
    const def = contentEntity(entity)
    if (def.source?.all) {
      // An empty or failed list never wipes the entity.
      const ids = await def.source.all().catch(() => [] as string[])
      if (!ids.length) continue
      const gone = await query(`DELETE FROM content_translations WHERE entity = $1 AND NOT (entity_id = ANY($2::text[]))`, [entity, ids])
      removed += gone.rowCount ?? 0
      continue
    }
    const res = await query(
      `DELETE FROM content_translations ct WHERE ct.entity = $1
          AND NOT EXISTS (SELECT 1 FROM ${def.table} s WHERE s."${idColumnOf(entity)}"::text = ct.entity_id)`,
      [entity]
    )
    removed += res.rowCount ?? 0
  }
  return removed
}
