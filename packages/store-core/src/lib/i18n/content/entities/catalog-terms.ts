// Attribute, spec and variant option texts: harvested into catalog_terms (translated once each, entity catalog_term)
// and read back as a term -> translation map for one language.
import * as React from 'react'
import type { Locale } from '@jeffi/i18n'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { getContentLocales } from '../source'
import { termId, termIdSql } from './catalog'

const STATE_KEY = 'cron_catalog_terms'
const FULL_EVERY_MS = 24 * 60 * 60 * 1000
// The job runs every 5 minutes; the overlap makes a late run lose nothing (the upsert is idempotent).
const RECENT = `now() - interval '20 minutes'`

const specEach = (col: string) => `jsonb_each_text(CASE WHEN jsonb_typeof(${col}) = 'object' THEN ${col} ELSE '{}'::jsonb END)`

/** Every attribute text of live products, or only those changed since `since` (SQL). */
export function harvestSql(since: string | null): string {
  const p = since ? ` AND p.updated_at > ${since}` : ''
  const pv = since ? ` AND (p.updated_at > ${since} OR v.updated_at > ${since})` : ''
  const ps = since ? ` AND (p.updated_at > ${since} OR s.updated_at > ${since})` : ''
  const product = (col: string) => `SELECT p.${col}::text AS t FROM products p WHERE p.is_active = true${p}`
  const variant = (expr: string, from = '') =>
    `SELECT ${expr} AS t FROM product_variants v JOIN products p ON p.id = v.product_id${from} WHERE p.is_active = true AND v.is_active = true${pv}`
  const sub = (expr: string, from = '') =>
    `SELECT ${expr} AS t FROM product_sub_variants s JOIN products p ON p.id = s.product_id${from} WHERE p.is_active = true AND s.is_active = true${ps}`
  const sources = [
    ...['material', 'finish', 'color', 'size', 'grade', 'pack_size', 'safety_rating', 'variant_type', 'sub_variant_type'].map(product),
    `SELECT unnest(p.target_audience) AS t FROM products p WHERE p.is_active = true${p}`,
    `SELECT e.key AS t FROM products p, ${specEach('p.specifications')} e WHERE p.is_active = true${p}`,
    `SELECT e.value AS t FROM products p, ${specEach('p.specifications')} e WHERE p.is_active = true${p}`,
    variant('v.variant_type'),
    variant('v.variant_name'),
    variant('v.sub_variant_type'),
    variant('e.key', `, ${specEach('v.attributes')} e`),
    variant('e.value', `, ${specEach('v.attributes')} e`),
    sub('s.sub_variant_name'),
    sub('e.key', `, ${specEach('s.attributes')} e`),
    sub('e.value', `, ${specEach('s.attributes')} e`),
  ]
  // Codes and numbers ("M6", "SS 316", "40mm", "SPB7100") have no word with lower-case letters and are left out; so are
  // the built-in option types, which the catalogs translate.
  return `WITH src AS (${sources.join('\n UNION ALL ')}),
    terms AS (
      SELECT DISTINCT ON (id) id, text FROM (
        SELECT ${termIdSql('src.t')} AS id, left(btrim(regexp_replace(src.t, '[_[:space:]]+', ' ', 'g')), 255) AS text FROM src
      ) x
      WHERE length(id) BETWEEN 3 AND 100 AND text ~ '[[:alpha:]][[:lower:]]{2,}' AND id NOT IN ('variant', 'unit')
      ORDER BY id, text
    )
    INSERT INTO catalog_terms (id, text) SELECT id, text FROM terms
    ON CONFLICT (id) DO UPDATE SET seen_at = now()`
}

type TermState = { fullAt?: string }

async function readState(): Promise<TermState> {
  const row = await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [STATE_KEY])
  try {
    const parsed = row?.value ? JSON.parse(row.value) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

async function writeState(state: TermState): Promise<void> {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [STATE_KEY, JSON.stringify(state)]
  )
}

/**
 * Adds the attribute texts of recently changed products to catalog_terms; once a day a full pass also drops texts no
 * live product uses any more (their translations go with the job's orphan clean-up). `full` forces the full pass,
 * `ifNever` runs only when no full pass has happened yet. Nothing for a store with one language.
 */
export async function harvestCatalogTerms(opts: { full?: boolean; ifNever?: boolean } = {}): Promise<number> {
  if (!(await getContentLocales()).targets.length) return 0
  const state = await readState()
  if (opts.ifNever && state.fullAt) return 0
  const full = opts.full || opts.ifNever || !state.fullAt || Date.now() - Date.parse(state.fullAt) > FULL_EVERY_MS
  const started = await queryOne<{ now: string }>(`SELECT now()::text AS now`)
  const res = await query(harvestSql(full ? null : RECENT))
  if (full && started) {
    await query(`DELETE FROM catalog_terms WHERE seen_at < $1::timestamptz`, [started.now])
    await writeState({ ...state, fullAt: new Date().toISOString() })
  }
  return res.rowCount ?? 0
}

async function termTranslationsUncached(locale: Locale, idsJson: string): Promise<Map<string, string>> {
  const ids = JSON.parse(idsJson) as string[]
  if (!ids.length) return new Map()
  const rows = await queryMany<{ entity_id: string; text: string }>(
    `SELECT entity_id, text FROM content_translations
      WHERE entity = 'catalog_term' AND locale = $1 AND entity_id = ANY($2::text[])
        AND status IN ('ready', 'stale') AND COALESCE(text, '') <> ''`,
    [locale, ids]
  )
  return new Map(rows.map(r => [r.entity_id, r.text]))
}

// React.cache exists only in server builds; plain call elsewhere (tests, scripts).
const memo = (React as unknown as { cache?: <F>(fn: F) => F }).cache ?? (<F>(fn: F) => fn)
const termTranslationsCached = memo(termTranslationsUncached)

/** Translations of these texts in `locale`, keyed by termId. Empty for the content language or on any failure. */
export async function termTranslations(texts: Iterable<unknown>, locale: Locale | null): Promise<Map<string, string>> {
  if (!locale) return new Map()
  const ids = new Set<string>()
  for (const t of texts) {
    if (typeof t !== 'string') continue
    const id = termId(t)
    if (id.length >= 3 && id.length <= 100) ids.add(id)
  }
  if (!ids.size) return new Map()
  return termTranslationsCached(locale, JSON.stringify([...ids].sort())).catch(() => new Map<string, string>())
}

/** A text's translation from the map, or the text itself. */
export function termLabel(map: ReadonlyMap<string, string>, text: string): string {
  return (map.size && map.get(termId(text))) || text
}

/** The map as a plain object, for client components (termId -> translation). */
export function termRecord(map: ReadonlyMap<string, string>): Record<string, string> {
  return Object.fromEntries(map)
}
