// Reads: translated values laid over source rows in one query per call, falling back to the source.
// Run it outside cachedStoreRead loaders: their keys hold no language and they may not read headers.
import * as React from 'react'
import { LOCALE_HEADER, isLocale, type Locale } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'
import { currentApp } from '@/lib/service-routing'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { queuedFields, type ContentEntityName } from './registry'
import { getContentLocales } from './source'
import { isPreviewRequest } from './preview-scope'

export type LocalizeSpec = {
  entity: ContentEntityName
  /** Key of a nested object holding the entity; absent = the row itself. */
  at?: string
  /** Key holding the entity's id. Defaults to id. */
  id?: string
  /** Row key per registered field where they differ ({ name: 'category_name' }). Unlisted fields use their own name. */
  columns?: Record<string, string>
  /** Only these fields (defaults to every registered one). */
  fields?: string[]
  /** Also lay the language's own URL slug over `slug`: for links only, never for filter values. */
  slug?: boolean
}

/** A product card or listing row: p.* plus categories { id, name, slug }. */
export const PRODUCT_CARD: LocalizeSpec[] = [{ entity: 'product', slug: true }, { entity: 'category', at: 'categories', fields: ['name'] }]
/** The product page row: its category and the parent's name too. */
export const PRODUCT_PAGE: LocalizeSpec[] = [
  ...PRODUCT_CARD,
  { entity: 'category', at: 'categories', id: 'parent_id', columns: { name: 'parent_name' }, fields: ['name'] },
]
/** Categories as filter values (the listing sidebar): the slug stays the store's own. */
export const CATEGORY: LocalizeSpec[] = [{ entity: 'category' }]
/** Categories linked to their own page. */
export const CATEGORY_LINK: LocalizeSpec[] = [{ entity: 'category', slug: true }]
/** A category page row: c.* plus parent_name. */
export const CATEGORY_PAGE: LocalizeSpec[] = [...CATEGORY_LINK, { entity: 'category', id: 'parent_category_id', columns: { name: 'parent_name' }, fields: ['name'] }]

/** Rows served for a language: ready, and human rows whose source changed since (still the owner's words). An out of
 * date machine row shows the source until someone has it translated again. */
export const SERVED = `(ct.status = 'ready' OR (ct.status = 'stale' AND ct.origin = 'human'))`

const SEP = '\u0000'
const lookupKey = (entity: string, id: string, field: string) => `${entity}${SEP}${id}${SEP}${field}`

type Row = Record<string, any>

function holder(row: Row, spec: LocalizeSpec): Row | null {
  if (!row || typeof row !== 'object') return null
  if (!spec.at) return row
  const nested = row[spec.at]
  return nested && typeof nested === 'object' && !Array.isArray(nested) ? nested : null
}

function specFields(spec: LocalizeSpec): string[] {
  const fields = spec.fields ?? queuedFields(spec.entity)
  return spec.slug ? [...fields, 'slug'] : fields
}

/** A lines field (a text[] column) comes back one item a line; a reply with another count keeps the source. */
function overlayValue(current: unknown, text: string): unknown {
  if (!Array.isArray(current)) return text
  const items = text.split('\n').map(s => s.trim()).filter(Boolean)
  return items.length === current.length ? items : current
}

/** Which ids of which entity a set of rows refers to. */
export function wantedIds(rows: readonly Row[], specs: readonly LocalizeSpec[]): Map<ContentEntityName, Set<string>> {
  const wanted = new Map<ContentEntityName, Set<string>>()
  for (const row of rows) {
    for (const spec of specs) {
      const id = holder(row, spec)?.[spec.id ?? 'id']
      if (id === null || id === undefined || id === '') continue
      const set = wanted.get(spec.entity) ?? new Set<string>()
      set.add(String(id))
      wanted.set(spec.entity, set)
    }
  }
  return wanted
}

/**
 * Copies of `rows` with each translated field replaced. A field the row does not carry, or whose source is empty,
 * stays as it is. Never changes the input (rows may be shared cached objects).
 */
export function applyTranslations<T extends Row>(rows: readonly T[], specs: readonly LocalizeSpec[], found: ReadonlyMap<string, string>): T[] {
  if (!found.size) return rows as T[]
  return rows.map(row => {
    if (!row || typeof row !== 'object') return row
    let out: Row = row
    for (const spec of specs) {
      const source = holder(out, spec)
      if (!source) continue
      const id = source[spec.id ?? 'id']
      if (id === null || id === undefined || id === '') continue
      let changed: Row | null = null
      for (const field of specFields(spec)) {
        const column = spec.columns?.[field] ?? field
        if (!(column in source)) continue
        const current = source[column]
        if (current === null || current === undefined || (typeof current === 'string' && !current.trim())) continue
        if (Array.isArray(current) && !current.length) continue
        const text = found.get(lookupKey(spec.entity, String(id), field))
        if (text === undefined || text === current) continue
        const value = overlayValue(current, text)
        if (value === current) continue
        changed ??= { ...source }
        changed[column] = value
      }
      if (!changed) continue
      out = spec.at ? { ...out, [spec.at]: changed } : changed
    }
    return out as T
  })
}

async function fetchTranslationsUncached(locale: Locale, request: string): Promise<Map<string, string>> {
  const wanted = JSON.parse(request) as [ContentEntityName, string[]][]
  if (!wanted.length) return new Map()
  const entities = wanted.flatMap(([entity, ids]) => ids.map(() => entity))
  const ids = wanted.flatMap(([, list]) => list)
  const rows = await queryMany<{ entity: string; entity_id: string; field: string; text: string }>(
    `SELECT ct.entity, ct.entity_id, ct.field, ct.text
       FROM content_translations ct
       JOIN UNNEST($2::text[], $3::text[]) AS w(entity, entity_id) ON w.entity = ct.entity AND w.entity_id = ct.entity_id
      WHERE ct.locale = $1 AND ${SERVED} AND ct.text IS NOT NULL AND ct.text <> ''`,
    [locale, entities, ids]
  )
  return new Map(rows.map(r => [lookupKey(r.entity, r.entity_id, r.field), r.text]))
}

// One round trip per distinct request within a render (metadata and the page body ask for the same row).
// React's client build has no cache (tests, scripts, message sends from a cron): there each call reads.
const memo = (React as unknown as { cache?: <F>(fn: F) => F }).cache ?? (<F>(fn: F) => fn)
const fetchTranslations = memo(fetchTranslationsUncached)

/** The language's current URL slugs (content_slugs), keyed like translations under the field 'slug'. */
async function fetchSlugsUncached(locale: Locale, request: string): Promise<Map<string, string>> {
  const wanted = JSON.parse(request) as [ContentEntityName, string[]][]
  if (!wanted.length) return new Map()
  const rows = await queryMany<{ entity: string; entity_id: string; slug: string }>(
    `SELECT cs.entity, cs.entity_id, cs.slug
       FROM content_slugs cs
       JOIN UNNEST($2::text[], $3::text[]) AS w(entity, entity_id) ON w.entity = cs.entity AND w.entity_id = cs.entity_id
      WHERE cs.locale = $1 AND cs.is_current`,
    [locale, wanted.flatMap(([entity, ids]) => ids.map(() => entity)), wanted.flatMap(([, list]) => list)]
  )
  return new Map(rows.map(r => [lookupKey(r.entity, r.entity_id, 'slug'), r.slug]))
}

const fetchSlugs = memo(fetchSlugsUncached)

async function slugsFor(locale: Locale, rows: readonly Row[], specs: readonly LocalizeSpec[]): Promise<Map<string, string>> {
  const withSlug = specs.filter(s => s.slug)
  if (!withSlug.length) return new Map()
  const wanted = wantedIds(rows, withSlug)
  if (!wanted.size) return new Map()
  // Its own catch: a store without the table still gets its translated text.
  return fetchSlugs(locale, serializeWanted(wanted)).catch(() => new Map<string, string>())
}

function serializeWanted(wanted: Map<ContentEntityName, Set<string>>): string {
  return JSON.stringify([...wanted.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([e, ids]) => [e, [...ids].sort()]))
}

export async function localizeRows<T extends Row>(rows: readonly T[], locale: Locale | null, specs: readonly LocalizeSpec[]): Promise<T[]> {
  if (!locale || !rows.length) return rows as T[]
  const wanted = wantedIds(rows, specs)
  if (!wanted.size) return rows as T[]
  try {
    const [found, slugs] = await Promise.all([fetchTranslations(locale, serializeWanted(wanted)), slugsFor(locale, rows, specs)])
    return applyTranslations(rows, specs, slugs.size ? new Map([...found, ...slugs]) : found)
  } catch (err) {
    // A missing table or a slow query must never take a page down: the source text is a valid answer.
    console.warn('[content-translation] overlay read failed:', (err as Error).message)
    return rows as T[]
  }
}

/** Groups holding a list of child rows (a category with its products): both levels, two lookups in all. */
export async function localizeGroups<T extends Row>(
  groups: readonly T[],
  locale: Locale | null,
  groupSpecs: readonly LocalizeSpec[],
  childKey: string,
  childSpecs: readonly LocalizeSpec[]
): Promise<T[]> {
  if (!locale || !groups.length) return groups as T[]
  const children = groups.flatMap(g => (Array.isArray(g?.[childKey]) ? (g[childKey] as Row[]) : []))
  const [outer, inner] = await Promise.all([localizeRows(groups, locale, groupSpecs), localizeRows(children, locale, childSpecs)])
  let i = 0
  return outer.map(g => (Array.isArray(g?.[childKey]) ? { ...g, [childKey]: (g[childKey] as Row[]).map(() => inner[i++]) } : g))
}

export async function localizeOne<T extends Row>(row: T | null | undefined, locale: Locale | null, specs: readonly LocalizeSpec[]): Promise<T | null> {
  if (!row) return row ?? null
  return (await localizeRows([row], locale, specs))[0]
}

/** The language to lay over content for this request, or null when it reads in the content language. */
export async function contentLocaleForRequest(explicit?: string | null): Promise<Locale | null> {
  const app = currentApp()
  // Staff edit the source; their screens never show a translation in its place.
  if (app === 'admin' || app === 'controller') return null
  // An admin preview shows the draft as the owner wrote it.
  if (isPreviewRequest()) return null
  try {
    const { targets } = await getContentLocales()
    if (!targets.length) return null
    let wanted: string | null = isLocale(explicit) ? explicit : null
    if (!wanted) {
      const { headers } = await import('next/headers')
      const forwarded = (await headers()).get(LOCALE_HEADER)
      wanted = isLocale(forwarded) ? forwarded : (await getStoreLocales()).defaultLocale
    }
    return isLocale(wanted) && targets.includes(wanted) ? wanted : null
  } catch {
    return null
  }
}

/** For callers holding a locale already (a queued message, a job): null when it is the content language. */
export async function contentLocaleFor(locale: string | null | undefined): Promise<Locale | null> {
  if (!isLocale(locale)) return null
  const { targets } = await getContentLocales().catch(() => ({ targets: [] as Locale[] }))
  return targets.includes(locale) ? locale : null
}
