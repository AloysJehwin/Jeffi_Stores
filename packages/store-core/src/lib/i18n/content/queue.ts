// What a source change marks out of date, and what an explicit request queues. Nothing is queued on its own: a save
// or the sweep only marks, and the owner picks the engine.
import type { Locale } from '@jeffi/i18n'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { CONTENT_ENTITY_NAMES, contentEntity, fieldOf, idColumnOf, type ContentEntityName } from './registry'
import { detectScriptLocale } from './language'
import { brandGlossary, entityTargets, getContentLocales, loadSources, sourceHash, type SourceRow } from './source'
import { reuseTranslations } from './memory'
import { scriptProblem } from './script'

export type TranslationStatus = 'pending' | 'ready' | 'stale' | 'failed'
export type TranslationOrigin = 'machine' | 'human'
/** 'free': the platform's translation model. 'ai': a language model, billed to the store. */
export type TranslationEngine = 'free' | 'ai'

export type ExistingRow = {
  id: string
  entity_id: string
  field: string
  locale: string
  origin: TranslationOrigin
  status: TranslationStatus
  source_hash: string | null
  engine?: TranslationEngine | null
  text?: string | null
}

export type StalePlan = {
  /** Their source changed. */
  stale: string[]
  /** Their source is back to what they were written from. */
  restore: string[]
  /** Machine rows with nothing left to translate. */
  remove: string[]
}

type SourceLocale = (source: SourceRow) => string | null

export function planStale(input: { sources: SourceRow[]; existing: ExistingRow[]; sourceLocale?: SourceLocale }): StalePlan {
  const plan: StalePlan = { stale: [], restore: [], remove: [] }
  const sources = new Map(input.sources.map(s => [s.id, s]))
  for (const row of input.existing) {
    const source = sources.get(row.entity_id)
    if (!source) continue
    const text = source.values[row.field] ?? ''
    // A per-row-language record (a review) is never translated into the language it is written in.
    if (!text || input.sourceLocale?.(source) === row.locale) {
      if (row.origin === 'machine') plan.remove.push(row.id)
      else if (!text && row.status !== 'stale') plan.stale.push(row.id)
      continue
    }
    // A row waiting for its translation reads the source when it runs.
    if (row.status === 'pending') continue
    if (row.source_hash === sourceHash(text)) {
      if (row.status === 'stale') plan.restore.push(row.id)
    } else if (row.status === 'failed') plan.remove.push(row.id)
    else if (row.status !== 'stale') plan.stale.push(row.id)
  }
  return plan
}

export type RequestKey = { entityId: string; field: string; locale: string }

const keyOf = (entityId: string, field: string, locale: string) => `${entityId}\u0000${field}\u0000${locale}`

/**
 * The rows an explicit request translates: what is missing, out of date, failed or in the wrong script, plus, for AI,
 * what only the free engine has translated. The owner's own words are left alone unless `force` (one field asked by
 * name).
 */
export function planRequest(input: {
  sources: SourceRow[]
  existing: ExistingRow[]
  fields: (source: SourceRow) => string[]
  targets: readonly Locale[]
  engine: TranslationEngine
  force?: boolean
  sourceLocale?: SourceLocale
  /** Names kept as written. */
  keep?: readonly string[]
  /** The store's content language, the source of a record with no language of its own. */
  from?: Locale | null
}): RequestKey[] {
  const existing = new Map(input.existing.map(r => [keyOf(r.entity_id, r.field, r.locale), r]))
  const out: RequestKey[] = []
  for (const source of input.sources) {
    const own = input.sourceLocale?.(source) ?? null
    for (const field of input.fields(source)) {
      const text = source.values[field] ?? ''
      if (!text) continue
      const hash = sourceHash(text)
      for (const locale of input.targets) {
        if (locale === own) continue
        const row = existing.get(keyOf(source.id, field, locale))
        const needed =
          !row ||
          input.force ||
          (row.origin === 'machine' &&
            (row.status !== 'ready' ||
              row.source_hash !== hash ||
              (input.engine === 'ai' && row.engine === 'free') ||
              (!!row.text && !!scriptProblem(text, row.text, locale, input.keep, own ?? input.from))))
        if (needed) out.push({ entityId: source.id, field, locale })
      }
    }
  }
  return out
}

async function applyStale(plan: StalePlan): Promise<void> {
  if (plan.stale.length) await query(`UPDATE content_translations SET status = 'stale', updated_at = now() WHERE id = ANY($1::uuid[])`, [plan.stale])
  if (plan.restore.length) await query(`UPDATE content_translations SET status = 'ready', updated_at = now() WHERE id = ANY($1::uuid[])`, [plan.restore])
  if (plan.remove.length) await query(`DELETE FROM content_translations WHERE id = ANY($1::uuid[]) AND origin = 'machine'`, [plan.remove])
}

async function currentRows(entity: ContentEntityName, ids: string[]) {
  return Promise.all([
    loadSources(entity, ids, { liveOnly: false }),
    queryMany<ExistingRow>(
      `SELECT id, entity_id, field, locale, origin, status, source_hash, engine, text FROM content_translations
        WHERE entity = $1 AND entity_id = ANY($2::text[])`,
      [entity, ids]
    ),
  ])
}

const rowLanguage = (entity: ContentEntityName, targets: Locale[], source?: Locale | null): SourceLocale | undefined =>
  contentEntity(entity).perRowLanguage ? s => detectScriptLocale(Object.values(s.values).join(' '), targets, source) : undefined

const unique = (ids: readonly string[]) => [...new Set(ids.map(String))].filter(Boolean)

/**
 * After these records changed: their translations of old text are marked out of date, and text translated before
 * (the same words on another layout or record) is copied, which costs nothing. Returns how many are out of date.
 */
export async function markChanged(entity: ContentEntityName, ids: readonly string[]): Promise<number> {
  const list = unique(ids)
  if (!list.length) return 0
  const content = await getContentLocales()
  const targets = entityTargets(entity, content)
  if (!targets.length) return 0
  const [sources, existing] = await currentRows(entity, list)
  const plan = planStale({ sources, existing, sourceLocale: rowLanguage(entity, targets, content.source) })
  await applyStale(plan)
  await reuseTranslations(entity, sources, targets).catch(() => 0)
  return plan.stale.length
}

export type RequestOptions = {
  engine: TranslationEngine
  /** Only these fields; every translated field when absent. */
  fields?: readonly string[]
  /** Only these languages; every one the store offers when absent. */
  locales?: readonly string[]
  /** Translate again whatever the rows hold. */
  force?: boolean
}

/** Queues what was asked for. Returns how many rows now wait for the engine. */
export async function requestTranslations(entity: ContentEntityName, ids: readonly string[], opts: RequestOptions): Promise<number> {
  const list = unique(ids)
  if (!list.length) return 0
  const content = await getContentLocales()
  const targets = entityTargets(entity, content).filter(l => !opts.locales || opts.locales.includes(l))
  if (!targets.length) return 0
  const [[sources, existing], keep] = await Promise.all([currentRows(entity, list), brandGlossary()])
  const selected = planRequest({
    sources,
    existing,
    fields: s => (opts.fields ?? Object.keys(s.values)).filter(f => (fieldOf(entity, f)?.policy ?? 'keep') !== 'keep'),
    targets,
    engine: opts.engine,
    force: opts.force,
    sourceLocale: rowLanguage(entity, targets, content.source),
    keep,
    from: content.source,
  })
  if (!selected.length) return 0
  await query(
    `INSERT INTO content_translations (entity, entity_id, field, locale, engine)
     SELECT $1, e, f, l, $5 FROM UNNEST($2::text[], $3::text[], $4::text[]) AS t(e, f, l)
     ON CONFLICT (entity, entity_id, field, locale) DO UPDATE
       SET origin = 'machine', status = 'pending', engine = EXCLUDED.engine, queued_at = now(), attempts = 0,
           last_error = NULL, locked_until = NULL, translated_by = NULL, updated_at = now()`,
    [entity, selected.map(r => r.entityId), selected.map(r => r.field), selected.map(r => r.locale), opts.engine]
  )
  const reused = opts.force ? 0 : await reuseTranslations(entity, sources, targets).catch(() => 0)
  return Math.max(selected.length - reused, 0)
}

// Job state, one site_settings row. The cron_ prefix keeps job bookkeeping from voiding the settings cache.
export const JOB_STATE_KEY = 'cron_content_translation'

export type BackfillState = {
  status: 'running' | 'done'
  startedAt: string
  by: string | null
  /** Absent on one started before there were two engines: the AI it showed the price of. */
  engine?: TranslationEngine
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
 * Marks translations of rows changed since the last sweep as out of date, for every writer that does not do it
 * itself. The first sweep only sets the cursor. It never translates.
 */
export async function sweepChanges(state: JobState): Promise<{ state: JobState; stale: number }> {
  const cursors = { ...(state.cursors ?? {}) }
  let stale = 0
  for (const entity of CONTENT_ENTITY_NAMES) {
    const def = contentEntity(entity)
    const since = cursors[entity]
    if (since && def.source?.all) {
      // No change column: look again at every record the store has translations of (a release can change a template).
      const known = await queryMany<{ id: string }>(`SELECT DISTINCT entity_id AS id FROM content_translations WHERE entity = $1`, [entity])
      const live = known.length ? await def.source.all().catch(() => [] as string[]) : []
      stale += await markChanged(entity, live)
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
    stale += await markChanged(entity, rows.map(r => r.id))
    cursors[entity] = rows[rows.length - 1].changed
  }
  return { state: { ...state, cursors }, stale }
}

const BACKFILL_PAGE = 500

/** One step of the backfill: queues the next page of live ids per entity. Resumable from the saved position. */
export async function backfillStep(state: JobState, pages = 2): Promise<{ state: JobState; queued: number }> {
  const backfill = state.backfill
  if (!backfill || backfill.status !== 'running') return { state, queued: 0 }
  const after = { ...backfill.after }
  const done = { ...backfill.done }
  let queued = 0
  const opts = { engine: backfill.engine ?? ('ai' as const) }
  for (const entity of CONTENT_ENTITY_NAMES) {
    if (done[entity]) continue
    const def = contentEntity(entity)
    if (def.source?.all) {
      queued += await requestTranslations(entity, await def.source.all(), opts)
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
        queued += await requestTranslations(entity, rows.map(r => r.id), opts)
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
