// What the admin Translations tab reads and does. Callers check the entity's scopes (registry `scopes`).
import type { Locale } from '@jeffi/i18n'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { relatedRecords, type RelatedRecord } from './children'
import { CONTENT_ENTITY_NAMES, contentEntity, fieldOf, fieldSql, hasDynamicFields, idColumnOf, isContentEntity, queuedFields, type ContentEntityName, type FieldKind, type FieldLabel, type FieldPolicy } from './registry'
import { brandGlossary, entityTargets, getContentLocales, loadSources, sourceHash, type ContentLocales } from './source'
import { markChanged, readJobState, requestTranslations, writeJobState, type BackfillState, type TranslationEngine, type TranslationOrigin, type TranslationStatus } from './queue'
import { hasForeignScript, scriptProblem } from './script'
import { TRANSLATION_FEATURE } from './translate'
import { drainTranslationQueue, type DrainResult } from './worker'

export type PanelRow = {
  field: string
  locale: Locale
  text: string | null
  status: TranslationStatus
  origin: TranslationOrigin
  /** Which engine wrote a machine text; null for staff text and for AI text from before there were two. */
  engine: TranslationEngine | null
  translatedAt: string | null
  model: string | null
  lastError: string | null
  /** The source changed since this text was written. */
  sourceChanged: boolean
  wrongScript: boolean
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
  /** The store's plan includes AI translation. */
  ai: boolean
  /** About what AI translating a field into one language costs the store, in INR. */
  price: Record<string, number>
  /** Records edited on this one's page (a product's FAQs and photos). */
  related: RelatedRecord[]
  store: StoreSummary
}

export class TranslationInputError extends Error {
  constructor(
    message: string,
    readonly code?: 'wrong_script'
  ) {
    super(message)
  }
}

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

// The gateway's model for AI copy, unless the store picked another.
const CLAUDE_COPY_MODEL = 'claude-haiku-5-5'

/** The wallet price of a translation volume on the model this store's AI copy runs on; 0 when it cannot be priced. */
export async function aiPricer(): Promise<(chars: number, strings: number) => number> {
  try {
    const { activeTextProvider } = await import('@/lib/shared/ai-client')
    const { aiChargeInr } = await import('@/lib/ai/billing')
    const claude = (await activeTextProvider()) === 'anthropic'
    let model = '*'
    if (claude) {
      const { getAiRouting } = await import('@/lib/providers/policy')
      model = (await getAiRouting().catch(() => null))?.models?.text?.anthropic ?? CLAUDE_COPY_MODEL
    }
    // Priced for a thousand of each unit: the charge is rounded to paise fractions.
    const [perIn, perOut] = await Promise.all(
      (['token_1k_in', 'token_1k_out'] as const).map(type => aiChargeInr('text', claude ? 'anthropic' : 'azure', model, [{ type, qty: 1000 }]))
    )
    return (chars, strings) => {
      const [i, o] = estimateUnits(chars, strings)
      return Math.round(((i.qty * perIn + o.qty * perOut) / 1000) * 10000) / 10000
    }
  } catch {
    return () => 0
  }
}

/** AI translation is part of the plans with storefront AI; the free engine is for every store. */
export async function aiTranslationAllowed(): Promise<boolean> {
  const { storefrontAiAllowed } = await import('@/lib/shared/storefront-ai')
  return storefrontAiAllowed().catch(() => false)
}

export async function getTranslationPanel(entity: ContentEntityName, id: string): Promise<TranslationPanel | null> {
  const [source] = await loadSources(entity, [id], { liveOnly: false })
  if (!source) return null
  const [locales, keep, rows, store, related, price, ai] = await Promise.all([
    getContentLocales(),
    brandGlossary(),
    queryMany<{
      field: string
      locale: Locale
      text: string | null
      status: TranslationStatus
      origin: TranslationOrigin
      engine: TranslationEngine | null
      translated_at: string | null
      model: string | null
      last_error: string | null
      source_hash: string | null
    }>(
      `SELECT field, locale, text, status, origin, engine, translated_at::text, model, last_error, source_hash
         FROM content_translations WHERE entity = $1 AND entity_id = $2 ORDER BY field, locale`,
      [entity, id]
    ),
    storeSummary(),
    relatedRecords(entity, id),
    aiPricer(),
    aiTranslationAllowed(),
  ])
  const names = hasDynamicFields(entity) ? [...queuedFields(entity), ...Object.keys(source.values).filter(f => !queuedFields(entity).includes(f))] : queuedFields(entity)
  const fields = names
    .filter(field => fieldOf(entity, field))
    .map(field => ({ field, ...fieldOf(entity, field)!, source: source.values[field] ?? '', ...(source.labels?.[field] ? { label: source.labels[field] } : {}) }))
  const texts = new Map(fields.map(f => [f.field, f.source]))
  const hashes = new Map(fields.map(f => [f.field, f.source ? sourceHash(f.source) : null]))
  return {
    entity,
    id,
    locales,
    fields,
    ai,
    price: Object.fromEntries(fields.filter(f => f.source).map(f => [f.field, price(f.source.length, 1)])),
    related,
    rows: rows.map(r => ({
      field: r.field,
      locale: r.locale,
      text: r.text,
      status: r.status,
      origin: r.origin,
      engine: r.engine,
      translatedAt: r.translated_at,
      model: r.model,
      lastError: r.last_error,
      sourceChanged: !!r.text && !!r.source_hash && r.source_hash !== hashes.get(r.field),
      // Staff may keep a name in Latin script; a machine text with none of the language's script is a miss.
      wrongScript:
        !!r.text &&
        (r.origin === 'human' ? hasForeignScript(texts.get(r.field) ?? '', r.text, r.locale, keep) : !!scriptProblem(texts.get(r.field) ?? '', r.text, r.locale, keep)),
    })),
    store,
  }
}

async function checkTarget(entity: ContentEntityName, field: string, locale: string): Promise<Locale> {
  const def = fieldOf(entity, field)
  if (!def || def.policy === 'keep') throw new TranslationInputError('This field is not translated')
  const match = entityTargets(entity, await getContentLocales()).find(l => l === locale)
  if (!match) throw new TranslationInputError('The store does not offer this language')
  return match
}

/** The owner's own words: served as is and never overwritten by a machine. Empty text removes the translation. */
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
    await query(`DELETE FROM content_translations WHERE entity = $1 AND entity_id = $2 AND field = $3 AND locale = $4`, [
      input.entity,
      input.id,
      input.field,
      locale,
    ])
    return
  }
  if (text.length > 20_000) throw new TranslationInputError('Too long')
  const sourceText = source.values[input.field] ?? ''
  if (hasForeignScript(sourceText, text, locale)) throw new TranslationInputError('The text is written in another language\'s script', 'wrong_script')
  await query(
    `INSERT INTO content_translations (entity, entity_id, field, locale, text, source_hash, origin, status, translated_at, translated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'human', 'ready', now(), $7, now())
     ON CONFLICT (entity, entity_id, field, locale) DO UPDATE
       SET text = EXCLUDED.text, source_hash = EXCLUDED.source_hash, origin = 'human', status = 'ready', engine = NULL,
           translated_at = now(), translated_by = EXCLUDED.translated_by, model = NULL,
           locked_until = NULL, last_error = NULL, attempts = 0, updated_at = now()`,
    [input.entity, input.id, input.field, locale, text, sourceText ? sourceHash(sourceText) : null, adminUuid(input.adminId)]
  )
}

export type TranslateRequest = {
  entity: ContentEntityName
  id: string
  engine: TranslationEngine
  fields?: string[]
  locale?: string
  /** Translate again what is already done, the owner's own words included. */
  force?: boolean
  /** Carry on with what an earlier step of this request left. */
  resume?: boolean
}

export type TranslateOutcome = {
  translated: number
  failed: number
  /** Rows still to run: ask again with `resume`. */
  remaining: number
  /** What this step debited the store (always 0 for the free engine). */
  chargedInr: number
  stoppedBy: DrainResult['stoppedBy']
}

const CALLS_PER_STEP: Record<TranslationEngine, number> = { ai: 2, free: 4 }

// An engine that refused leaves nothing half done: rows with no text go, the others read as before.
async function cancelRequest(entity: ContentEntityName, id: string, engine: TranslationEngine): Promise<void> {
  const mine = `entity = $1 AND entity_id = $2 AND engine = $3 AND status = 'pending' AND origin = 'machine'`
  await query(`DELETE FROM content_translations WHERE ${mine} AND text IS NULL`, [entity, id, engine])
  await query(
    `UPDATE content_translations
        SET status = 'stale', engine = CASE WHEN model LIKE 'mt%' THEN 'free' ELSE engine END,
            locked_until = NULL, attempts = 0, updated_at = now()
      WHERE ${mine}`,
    [entity, id, engine]
  )
  await markChanged(entity, [id])
}

/** One bounded step of a request the admin made: queue what was asked, translate some of it, say what is left. */
export async function translateRecord(input: TranslateRequest): Promise<TranslateOutcome> {
  const { entity, id, engine } = input
  for (const field of input.fields ?? []) {
    const def = fieldOf(entity, field)
    if (!def || def.policy === 'keep') throw new TranslationInputError('This field is not translated')
  }
  const targets = entityTargets(entity, await getContentLocales())
  if (!targets.length) throw new TranslationInputError('The store offers one language')
  if (input.locale && !targets.some(l => l === input.locale)) throw new TranslationInputError('The store does not offer this language')
  if (!input.resume) {
    await requestTranslations(entity, [id], {
      engine,
      fields: input.fields,
      locales: input.locale ? [input.locale] : undefined,
      force: input.force,
    })
  }
  const drain = await drainTranslationQueue({
    cacheNamespace: (await resolveTenant())?.tenantId ?? 'platform',
    entity,
    ids: [id],
    engine,
    maxCalls: CALLS_PER_STEP[engine],
  })
  const refused = drain.stoppedBy === 'wallet' || drain.stoppedBy === 'engine'
  if (refused) await cancelRequest(entity, id, engine)
  const left = refused
    ? null
    : await queryOne<{ n: string }>(
        `SELECT count(*)::text AS n FROM content_translations
          WHERE entity = $1 AND entity_id = $2 AND engine = $3 AND status = 'pending' AND origin = 'machine'
            AND (locked_until IS NULL OR locked_until < now())`,
        [entity, id, engine]
      )
  return { translated: drain.translated, failed: drain.failed, remaining: Number(left?.n ?? 0), chargedInr: drain.chargedInr, stoppedBy: drain.stoppedBy }
}

const REPAIR_PAGE = 2000

type Written = { id: string; entity: string; entity_id: string; field: string; locale: Locale; text: string }

/**
 * Finds machine translations written in another language's script and queues them again on the free engine; the
 * source text shows meanwhile. Returns how many.
 */
export async function repairWrongScript(): Promise<number> {
  let after = '00000000-0000-0000-0000-000000000000'
  let fixed = 0
  for (;;) {
    const rows = await queryMany<Written>(
      `SELECT id::text AS id, entity, entity_id, field, locale, text FROM content_translations
        WHERE origin = 'machine' AND text IS NOT NULL AND id > $1::uuid ORDER BY id LIMIT ${REPAIR_PAGE}`,
      [after]
    )
    if (!rows.length) break
    after = rows[rows.length - 1].id
    const wrong: string[] = []
    const suspects = rows.filter(r => hasForeignScript('', r.text, r.locale))
    for (const entity of new Set(suspects.map(r => r.entity))) {
      if (!isContentEntity(entity)) continue
      const list = suspects.filter(r => r.entity === entity)
      // A name the source itself carries in another script is not a fault.
      const sources = new Map((await loadSources(entity, [...new Set(list.map(r => r.entity_id))], { liveOnly: false })).map(s => [s.id, s.values]))
      wrong.push(...list.filter(r => hasForeignScript(sources.get(r.entity_id)?.[r.field] ?? '', r.text, r.locale)).map(r => r.id))
    }
    if (wrong.length) {
      await query(
        `UPDATE content_translations
            SET text = NULL, status = 'pending', engine = 'free', queued_at = now(), attempts = 0, locked_until = NULL,
                last_error = NULL, updated_at = now()
          WHERE id = ANY($1::uuid[])`,
        [wrong]
      )
      fixed += wrong.length
    }
    if (rows.length < REPAIR_PAGE) break
  }
  // Translations of messages are made again when somebody next asks for them.
  const kept = await queryMany<{ source_hash: string; locale: Locale; text: string }>(`SELECT source_hash, locale, text FROM text_translations`)
  const bad = kept.filter(r => hasForeignScript('', r.text, r.locale))
  if (bad.length) {
    await query(
      `DELETE FROM text_translations t USING UNNEST($1::text[], $2::text[]) AS b(source_hash, locale)
        WHERE t.source_hash = b.source_hash AND t.locale = b.locale`,
      [bad.map(r => r.source_hash), bad.map(r => r.locale)]
    )
  }
  return fixed + bad.length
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
      queryMany<{ entity_id: string; field: string; locale: string; source_hash: string | null; status: string; origin: string; engine: string | null }>(
        `SELECT entity_id, field, locale, source_hash, status, origin, engine FROM content_translations WHERE entity = $1 AND entity_id = ANY($2::text[])`,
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
          const needs = !row || (row.origin === 'machine' && (row.status !== 'ready' || row.source_hash !== hash || row.engine === 'free'))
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
      WHERE ct.id IS NULL
         OR (ct.origin = 'machine' AND (ct.status <> 'ready' OR ct.engine = 'free' OR ct.source_hash IS DISTINCT FROM ${HASH_SQL('src.text')}))`,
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

/** Starts (or restarts) the backfill with the engine the owner picked: the cron queues and translates it page by page. */
export async function startBackfill(input: { adminId: string | null; estimateInr: number; engine: TranslationEngine }): Promise<BackfillState> {
  const { targets } = await getContentLocales()
  if (!targets.length) throw new TranslationInputError('The store offers one language')
  await (await import('./entities/catalog-terms')).harvestCatalogTerms({ full: true }).catch(() => 0)
  const state = await readJobState()
  const backfill: BackfillState = {
    status: 'running',
    startedAt: new Date().toISOString(),
    by: input.adminId,
    engine: input.engine,
    estimateInr: input.engine === 'ai' ? input.estimateInr : 0,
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
