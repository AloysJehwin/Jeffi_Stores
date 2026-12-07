// The catalog glossary: every attribute term (catalog_terms) with its translation in each store language, for the
// admin page that corrects and approves them. Edits and approvals go through admin.ts (saveHumanTranslation).
import type { Locale } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'
import { getContentLocales, type ContentLocales } from './source'
import type { TranslationOrigin, TranslationStatus } from './queue'

export const GLOSSARY_FILTERS = ['all', 'review', 'missing', 'human'] as const
export type GlossaryFilter = (typeof GLOSSARY_FILTERS)[number]
export const GLOSSARY_PAGE_SIZE = 50

export type GlossaryCell = { text: string | null; status: TranslationStatus; origin: TranslationOrigin }
/** priceInr: about what AI translating the term into one language costs (the API adds it, with `ai`). */
export type GlossaryTerm = { id: string; text: string; translations: Partial<Record<Locale, GlossaryCell>>; priceInr?: number }
export type GlossaryPage = { locales: ContentLocales; terms: GlossaryTerm[]; total: number; page: number; pageSize: number; ai?: boolean }

const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`

// In one language (the placeholder LOC): review = a machine text nobody approved; missing = no text yet;
// human = written or approved by staff.
const FILTER_SQL: Record<Exclude<GlossaryFilter, 'all'>, string> = {
  review: `count(*) FILTER (WHERE ct.locale = LOC AND ct.origin = 'machine' AND ct.text IS NOT NULL) > 0`,
  missing: `count(*) FILTER (WHERE ct.locale = LOC AND ct.text IS NOT NULL) = 0`,
  human: `count(*) FILTER (WHERE ct.locale = LOC AND ct.origin = 'human') > 0`,
}

/** One page of terms, A to Z, matched on the term or any of its translations; `filter` reads `locale`'s rows. */
export async function listGlossary(input: { q?: string; locale?: string | null; filter?: GlossaryFilter; page?: number }): Promise<GlossaryPage> {
  const locales = await getContentLocales()
  const page = Math.max(1, Math.floor(input.page ?? 1))
  const empty = { locales, terms: [], total: 0, page, pageSize: GLOSSARY_PAGE_SIZE }
  if (!locales.targets.length) return empty
  const locale = locales.targets.find(l => l === input.locale) ?? locales.targets[0]
  const q = input.q?.trim().slice(0, 100) ?? ''
  const params: unknown[] = [locales.targets, (page - 1) * GLOSSARY_PAGE_SIZE]
  const next = (value: unknown) => {
    params.push(value)
    return `$${params.length}`
  }
  let where = ''
  if (q) {
    const like = next(likeTerm(q))
    where = `WHERE t.text ILIKE ${like} OR EXISTS (
              SELECT 1 FROM content_translations x
               WHERE x.entity = 'catalog_term' AND x.entity_id = t.id AND x.field = 'text' AND x.text ILIKE ${like})`
  }
  const having = input.filter && input.filter !== 'all' ? `HAVING ${FILTER_SQL[input.filter].replace('LOC', next(locale))}` : ''
  const rows = await queryMany<{ id: string; text: string; translations: GlossaryTerm['translations']; total: string }>(
    `SELECT t.id, t.text, count(*) OVER ()::text AS total,
            COALESCE(json_object_agg(ct.locale, json_build_object('text', ct.text, 'status', ct.status, 'origin', ct.origin))
                       FILTER (WHERE ct.locale = ANY($1::text[])), '{}'::json) AS translations
       FROM catalog_terms t
       LEFT JOIN content_translations ct ON ct.entity = 'catalog_term' AND ct.entity_id = t.id AND ct.field = 'text'
      ${where}
      GROUP BY t.id, t.text
      ${having}
      ORDER BY lower(t.text), t.id
      LIMIT ${GLOSSARY_PAGE_SIZE} OFFSET $2`,
    params
  )
  return {
    ...empty,
    terms: rows.map(r => ({ id: r.id, text: r.text, translations: r.translations ?? {} })),
    total: Number(rows[0]?.total ?? 0),
  }
}
