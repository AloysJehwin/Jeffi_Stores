// What the admin Translations panel reads and changes. Callers check the entity's scopes (registry `scopes`).
import type { Locale } from '@jeffi/i18n'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { resolveTenant, runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { CONTENT_ENTITY_NAMES, contentEntity, fieldOf, fieldSql, hasDynamicFields, idColumnOf, queuedFields, type ContentEntityName, type FieldKind, type FieldLabel, type FieldPolicy } from './registry'
import { getContentLocales, loadSources, sourceHash, type ContentLocales } from './source'
import { queueTranslations, readJobState, writeJobState, type BackfillState, type TranslationOrigin, type TranslationStatus } from './queue'
import { TRANSLATION_FEATURE } from './translate'

export type PanelRow = {
  field: string
  locale: Locale
  text: string | null
  status: TranslationStatus
  origin: TranslationOrigin
  translatedAt: string | null
  model: string | null
  lastError: string | null
  /** The source changed since this text was written. */
  sourceChanged: boolean
}

export type StoreSummary = {
  pending: number
  failed: number
  ready: number
  /** This month's translation spend, from ai_usage. */
  monthInr: number
  paused: boolean
  backfill: BackfillState | null
}

export type TranslationPanel = {
  entity: ContentEntityName
  id: string
  locales: ContentLocales
  /** label: where a dynamic field sits (a block's heading, a policy section). */
  fields: { field: string; policy: FieldPolicy; kind: FieldKind; source: string; label?: FieldLabel }[]
  rows: PanelRow[]
  store: StoreSummary
}

export class TranslationInputError extends Error {}

// translated_by is a uuid; API-key and service principals have other ids.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const adminUuid = (id: string | null) => (id && UUID_RE.test(id) ? id : null)

export async function storeSummary(): Promise<StoreSummary> {
  const [counts, spend, state] = await Promise.all([
    queryMany<{ status: TranslationStatus; n: string }>(`SELECT status, count(*)::text AS n FROM content_translations GROUP BY status`),
    queryOne<{ inr: string | null }>(
      `SELECT COALESCE(sum(price_inr), 0)::text AS inr FROM ai_usage WHERE feature = $1 AND created_at >= date_trunc('month', now())`,
      [TRANSLATION_FEATURE]
    ).catch(() => null),
    readJobState(),
  ])
  const n = (s: TranslationStatus) => Number(counts.find(c => c.status === s)?.n ?? 0)
  return {
    pending: n('pending'),
    failed: n('failed'),
    ready: n('ready') + n('stale'),
    monthInr: Math.round(Number(spend?.inr ?? 0) * 100) / 100,
    paused: !!state.paused,
    backfill: state.backfill ?? null,
  }
}

export async function getTranslationPanel(entity: ContentEntityName, id: string): Promise<TranslationPanel | null> {
  const [source] = await loadSources(entity, [id], { liveOnly: false })
  if (!source) return null
  const [locales, rows, store] = await Promise.all([
    getContentLocales(),
    queryMany<{
      field: string
      locale: Locale
      text: string | null
      status: TranslationStatus
      origin: TranslationOrigin
      translated_at: string | null
      model: string | null
      last_error: string | null
      source_hash: string | null
    }>(
      `SELECT field, locale, text, status, origin, translated_at::text, model, last_error, source_hash
         FROM content_translations WHERE entity = $1 AND entity_id = $2 ORDER BY field, locale`,
      [entity, id]
    ),
    storeSummary(),
  ])
  const names = hasDynamicFields(entity) ? [...queuedFields(entity), ...Object.keys(source.values).filter(f => !queuedFields(entity).includes(f))] : queuedFields(entity)
  const fields = names
    .filter(field => fieldOf(entity, field))
    .map(field => ({ field, ...fieldOf(entity, field)!, source: source.values[field] ?? '', ...(source.labels?.[field] ? { label: source.labels[field] } : {}) }))
  const hashes = new Map(fields.map(f => [f.field, f.source ? sourceHash(f.source) : null]))
  return {
    entity,
    id,
    locales,
    fields,
    rows: rows.map(r => ({
      field: r.field,
      locale: r.locale,
      text: r.text,
      status: r.status,
      origin: r.origin,
      translatedAt: r.translated_at,
      model: r.model,
      lastError: r.last_error,
      sourceChanged: !!r.text && !!r.source_hash && r.source_hash !== hashes.get(r.field),
    })),
    store,
  }
}

async function checkTarget(entity: ContentEntityName, field: string, locale: string): Promise<Locale> {
  const def = fieldOf(entity, field)
  if (!def || def.policy === 'keep') throw new TranslationInputError('This field is not translated')
  const { targets } = await getContentLocales()
  const match = targets.find(l => l === locale)
  if (!match) throw new TranslationInputError('The store does not offer this language')
  return match
}

/** The owner's own words: served as is and never overwritten by a machine. Empty text hands the field back to the machine. */
export async function saveHumanTranslation(input: {
  entity: ContentEntityName
  id: string
  field: string
  locale: string
  text: string
  adminId: string | null
}): Promise<void> {
  const locale = await checkTarget(input.entity, input.field, input.locale)
  const [source] = await loadSources(input.entity, [input.id], { liveOnly: false })
  if (!source) throw new TranslationInputError('Not found')
  const text = input.text.trim()
  if (!text) {
    await retranslate({ entity: input.entity, id: input.id, field: input.field, locale })
    return
  }
  if (text.length > 20_000) throw new TranslationInputError('Too long')
  const sourceText = source.values[input.field] ?? ''
  await query(
    `INSERT INTO content_translations (entity, entity_id, field, locale, text, source_hash, origin, status, translated_at, translated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'human', 'ready', now(), $7, now())
     ON CONFLICT (entity, entity_id, field, locale) DO UPDATE
       SET text = EXCLUDED.text, source_hash = EXCLUDED.source_hash, origin = 'human', status = 'ready',
           translated_at = now(), translated_by = EXCLUDED.translated_by, model = NULL,
           locked_until = NULL, last_error = NULL, attempts = 0, updated_at = now()`,
    [input.entity, input.id, input.field, locale, text, sourceText ? sourceHash(sourceText) : null, adminUuid(input.adminId)]
  )
}

/**
 * Hands rows back to the machine and queues them: one field and language, a field in every language, or the whole
 * entity. Human text is replaced once the new translation lands. Returns how many rows were queued.
 */
export async function retranslate(input: { entity: ContentEntityName; id: string; field?: string; locale?: string }): Promise<number> {
  if (input.field) {
    const def = fieldOf(input.entity, input.field)
    if (!def || def.policy === 'keep') throw new TranslationInputError('This field is not translated')
  }
  const { targets } = await getContentLocales()
  if (input.locale && !targets.some(l => l === input.locale)) throw new TranslationInputError('The store does not offer this language')
  const params: unknown[] = [input.entity, input.id]
  let filter = ''
  if (input.field) {
    params.push(input.field)
    filter += ` AND field = $${params.length}`
  }
  if (input.locale) {
    params.push(input.locale)
    filter += ` AND locale = $${params.length}`
  }
  const res = await query(
    `UPDATE content_translations
        SET origin = 'machine', status = 'pending', queued_at = now(), attempts = 0, locked_until = NULL,
            last_error = NULL, translated_by = NULL, updated_at = now()
      WHERE entity = $1 AND entity_id = $2${filter}`,
    params
  )
  // Rows that never existed (a language added since) come from the normal queueing.
  const added = await queueTranslations(input.entity, [input.id])
  await kick(input.entity, input.id)
  return (res.rowCount ?? 0) + added
}

async function kick(entity: ContentEntityName, id: string): Promise<void> {
  const ctx = await resolveTenant()
  const { drainTranslationQueue } = await import('./worker')
  const run = () => drainTranslationQueue({ cacheNamespace: ctx?.tenantId ?? 'platform', entity, ids: [id], maxCalls: 6 })
  void (ctx ? runWithTenantContext(ctx, run) : run()).catch(err =>
    console.warn('[content-translation] re-translate run failed:', (err as Error).message)
  )
}

export type BackfillEstimate = {
  locales: ContentLocales
  /** Strings to translate (one per field and language), already queued ones included. */
  strings: number
  chars: number
  /** Upper bound in INR: the dearest text model on the price list, with the store's margin. */
  maxInr: number
  entities: { entity: ContentEntityName; rows: number; strings: number; chars: number }[]
}

// English source runs about 4 characters a token; output in an Indian script about one token per 1.3 characters.
const CHARS_PER_TOKEN_IN = 4
const OUT_TOKENS_PER_CHAR = 0.75
// System prompt and JSON keys, per string.
const OVERHEAD_TOKENS = 40

/** Pure: the price-list units for a translation volume. */
export function estimateUnits(chars: number, strings: number): { type: 'token_1k_in' | 'token_1k_out'; qty: number }[] {
  return [
    { type: 'token_1k_in', qty: (chars / CHARS_PER_TOKEN_IN + strings * OVERHEAD_TOKENS) / 1000 },
    { type: 'token_1k_out', qty: (chars * OUT_TOKENS_PER_CHAR) / 1000 },
  ]
}

const HASH_SQL = (col: string) => `encode(sha256(convert_to(${col}, 'UTF8')), 'hex')`

const SOURCE_PAGE = 200

/** The same count for an entity whose text is not columns: its live sources read page by page. */
async function sourceWork(entity: ContentEntityName, targets: Locale[]) {
  const def = contentEntity(entity)
  const idCol = idColumnOf(entity)
  let rows = 0
  let strings = 0
  let chars = 0
  let after = ''
  for (;;) {
    const ids = def.source?.all
      ? await def.source.all()
      : (await queryMany<{ id: string }>(
          `SELECT "${idCol}"::text AS id FROM ${def.table} WHERE (${def.liveWhere}) AND "${idCol}"::text > $1 ORDER BY "${idCol}"::text LIMIT ${SOURCE_PAGE}`,
          [after]
        )).map(r => r.id)
    if (!ids.length) break
    const [sources, done] = await Promise.all([
      loadSources(entity, ids),
      queryMany<{ entity_id: string; field: string; locale: string; source_hash: string | null; status: string; origin: string }>(
        `SELECT entity_id, field, locale, source_hash, status, origin FROM content_translations WHERE entity = $1 AND entity_id = ANY($2::text[])`,
        [entity, ids]
      ),
    ])
    const have = new Map(done.map(r => [`${r.entity_id}\u0000${r.field}\u0000${r.locale}`, r]))
    for (const src of sources) {
      let counted = false
      for (const [field, text] of Object.entries(src.values)) {
        if (!text || !fieldOf(entity, field) || fieldOf(entity, field)!.policy === 'keep') continue
        const hash = sourceHash(text)
        for (const locale of targets) {
          const row = have.get(`${src.id}\u0000${field}\u0000${locale}`)
          const needs = !row || row.status === 'pending' || (row.origin === 'machine' && row.status === 'ready' && row.source_hash !== hash)
          if (!needs) continue
          strings++
          chars += text.length
          counted = true
        }
      }
      if (counted) rows++
    }
    if (def.source?.all) break
    after = ids[ids.length - 1]
    if (ids.length < SOURCE_PAGE) break
  }
  return { entity, rows, strings, chars }
}

async function entityWork(entity: ContentEntityName, targets: Locale[]) {
  const def = contentEntity(entity)
  if (def.source) return sourceWork(entity, targets)
  const idCol = idColumnOf(entity)
  const fields = queuedFields(entity)
  const values = fields.map((f, i) => `($${i + 3}::text, ${fieldSql(entity, f, 's.')}::text)`).join(', ')
  const row = await queryOne<{ rows: string; strings: string; chars: string }>(
    `WITH src AS (
       SELECT s."${idCol}"::text AS id, f.field, btrim(f.text) AS text
         FROM ${def.table} s CROSS JOIN LATERAL (VALUES ${values}) AS f(field, text)
        WHERE (${def.liveWhere}) AND btrim(COALESCE(f.text, '')) <> ''
     )
     SELECT (SELECT count(DISTINCT id) FROM src)::text AS rows, count(*)::text AS strings, COALESCE(sum(length(src.text)), 0)::text AS chars
       FROM src CROSS JOIN UNNEST($2::text[]) AS l(locale)
       LEFT JOIN content_translations ct
         ON ct.entity = $1 AND ct.entity_id = src.id AND ct.field = src.field AND ct.locale = l.locale
      WHERE ct.id IS NULL OR ct.status = 'pending'
         OR (ct.origin = 'machine' AND ct.status = 'ready' AND ct.source_hash IS DISTINCT FROM ${HASH_SQL('src.text')})`,
    [entity, targets, ...fields]
  )
  return { entity, rows: Number(row?.rows ?? 0), strings: Number(row?.strings ?? 0), chars: Number(row?.chars ?? 0) }
}

export async function estimateBackfill(): Promise<BackfillEstimate> {
  const locales = await getContentLocales()
  if (!locales.targets.length) return { locales, strings: 0, chars: 0, maxInr: 0, entities: [] }
  // The attribute vocabulary is counted too: harvest it once if the job has not yet.
  await (await import('./entities/catalog-terms')).harvestCatalogTerms({ ifNever: true }).catch(() => 0)
  const entities = await Promise.all(CONTENT_ENTITY_NAMES.map(e => entityWork(e, locales.targets)))
  const strings = entities.reduce((n, e) => n + e.strings, 0)
  const chars = entities.reduce((n, e) => n + e.chars, 0)
  const { aiChargeInr } = await import('@/lib/ai/billing')
  const maxInr = strings ? await aiChargeInr('text', 'auto', '*', estimateUnits(chars, strings)) : 0
  return { locales, strings, chars, maxInr: Math.ceil(maxInr * 100) / 100, entities }
}

/** Starts (or restarts) the backfill: the cron queues and translates it page by page. */
export async function startBackfill(input: { adminId: string | null; estimateInr: number }): Promise<BackfillState> {
  const { targets } = await getContentLocales()
  if (!targets.length) throw new TranslationInputError('The store offers one language')
  await (await import('./entities/catalog-terms')).harvestCatalogTerms({ full: true }).catch(() => 0)
  const state = await readJobState()
  const backfill: BackfillState = {
    status: 'running',
    startedAt: new Date().toISOString(),
    by: input.adminId,
    estimateInr: input.estimateInr,
    after: {},
    done: {},
  }
  await writeJobState({ ...state, paused: false, backfill })
  return backfill
}

export async function setTranslationPaused(paused: boolean): Promise<void> {
  const state = await readJobState()
  await writeJobState({ ...state, paused })
}
