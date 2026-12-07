// Each language's own URL slug for products and categories, made from the translated name (content_slugs). Old
// slugs stay so their links redirect; a page reached by any slug of an entity redirects to the request language's one.
import type { Locale } from '@jeffi/i18n'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { contentEntity } from '../registry'
import { SLUG_ENTITIES, type SlugEntity } from './catalog'

const MAX_SLUG = 80
const SYNC_BATCH = 300
const MAX_SUFFIX = 50

/** A URL slug in any script: letters, marks and digits joined by hyphens, at most 80 characters. Pure. */
export function unicodeSlug(text: string): string {
  const s = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return [...s].slice(0, MAX_SLUG).join('').replace(/-+$/, '')
}

/** A route param as written by the visitor: percent-decoded when it decodes. */
export function decodeSlugParam(raw: string): string {
  try {
    return decodeURIComponent(raw).normalize('NFC')
  } catch {
    return raw
  }
}

/** A slug path segment, percent-encoded for headers and links (ASCII slugs come out unchanged). */
export const slugPath = (prefix: string, slug: string) => `${prefix}/${encodeURIComponent(slug)}`

/** `path` with a page's query kept: a redirect to another slug of the same page. */
export function withSearch(path: string, search: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) for (const v of [value ?? []].flat()) q.append(key, v)
  const s = q.toString()
  return s ? `${path}?${s}` : path
}

async function taken(entity: SlugEntity, id: string, slug: string): Promise<boolean> {
  const { table } = contentEntity(entity)
  const row = await queryOne<{ hit: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM content_slugs WHERE entity = $1 AND slug = $2 AND entity_id <> $3)
         OR EXISTS (SELECT 1 FROM ${table} WHERE slug = $2 AND id::text <> $3) AS hit`,
    [entity, slug, id]
  )
  return !!row?.hit
}

/** The base, or base-2, base-3 ...: never a slug of another record, in any language or its source slug. */
async function uniqueSlug(entity: SlugEntity, id: string, base: string): Promise<string | null> {
  for (let n = 1; n <= MAX_SUFFIX; n++) {
    const slug = n === 1 ? base : `${base}-${n}`
    if (!(await taken(entity, id, slug))) return slug
  }
  return null
}

async function setCurrent(entity: SlugEntity, id: string, locale: string, slug: string, hash: string): Promise<void> {
  await query(
    `UPDATE content_slugs SET is_current = false, updated_at = now()
      WHERE entity = $1 AND entity_id = $2 AND locale = $3 AND is_current AND slug <> $4`,
    [entity, id, locale, slug]
  )
  await query(
    `INSERT INTO content_slugs (entity, entity_id, locale, slug, name_hash, is_current) VALUES ($1, $2, $3, $4, $5, true)
     ON CONFLICT (entity, locale, slug) DO UPDATE SET is_current = true, name_hash = EXCLUDED.name_hash, updated_at = now()
      WHERE content_slugs.entity_id = EXCLUDED.entity_id`,
    [entity, id, locale, slug, hash]
  )
}

/**
 * Gives every translated name its slug: new names get one, a changed name gets a new one and the old one keeps
 * redirecting. Runs after each translation pass. Returns how many slugs it wrote.
 */
export async function syncLocalizedSlugs(): Promise<number> {
  const rows = await queryMany<{ entity: SlugEntity; entity_id: string; locale: Locale; text: string; hash: string }>(
    `SELECT ct.entity, ct.entity_id, ct.locale, ct.text, encode(sha256(convert_to(ct.text, 'UTF8')), 'hex') AS hash
       FROM content_translations ct
       LEFT JOIN content_slugs cs
         ON cs.entity = ct.entity AND cs.entity_id = ct.entity_id AND cs.locale = ct.locale AND cs.is_current
      WHERE ct.entity = ANY($1::text[]) AND ct.field = 'name' AND ct.status IN ('ready', 'stale') AND COALESCE(ct.text, '') <> ''
        AND (cs.id IS NULL OR cs.name_hash IS DISTINCT FROM encode(sha256(convert_to(ct.text, 'UTF8')), 'hex')
             -- A record created since took this slug as its own: ours moves on (base-2), the old one stays history.
             OR (ct.entity = 'product' AND EXISTS (SELECT 1 FROM products s WHERE s.slug = cs.slug AND s.id::text <> ct.entity_id))
             OR (ct.entity = 'category' AND EXISTS (SELECT 1 FROM categories s WHERE s.slug = cs.slug AND s.id::text <> ct.entity_id)))
      ORDER BY ct.updated_at
      LIMIT ${SYNC_BATCH}`,
    [SLUG_ENTITIES]
  )
  let written = 0
  for (const row of rows) {
    const base = unicodeSlug(row.text)
    const slug = base ? await uniqueSlug(row.entity, row.entity_id, base) : null
    if (!slug) continue
    await setCurrent(row.entity, row.entity_id, row.locale, slug, row.hash)
    written++
  }
  return written
}

/**
 * The store's own slug for a slug that may be a translated (or an old translated) one; null when no record has it.
 * Callers look the slug up as a source slug first.
 */
export async function sourceSlugFor(entity: SlugEntity, slug: string): Promise<string | null> {
  const { table } = contentEntity(entity)
  const row = await queryOne<{ slug: string }>(
    `SELECT s.slug FROM content_slugs cs JOIN ${table} s ON s.id::text = cs.entity_id
      WHERE cs.entity = $1 AND cs.slug = $2 ORDER BY cs.is_current DESC LIMIT 1`,
    [entity, slug]
  ).catch(() => null)
  return row?.slug ?? null
}

/** The store's own slug for a route param that may be a translated one: APIs given a slug from a link. */
export async function storeSlug(entity: SlugEntity, param: string): Promise<string> {
  const slug = decodeSlugParam(param)
  const { table } = contentEntity(entity)
  const own = await queryOne(`SELECT 1 AS hit FROM ${table} WHERE slug = $1 LIMIT 1`, [slug]).catch(() => null)
  return own ? slug : ((await sourceSlugFor(entity, slug)) ?? slug)
}

/** One record's current slug in each language that has one (hreflang links). */
export async function localizedSlugs(entity: SlugEntity, id: string): Promise<Partial<Record<Locale, string>>> {
  const rows = await queryMany<{ locale: Locale; slug: string }>(
    `SELECT locale, slug FROM content_slugs WHERE entity = $1 AND entity_id = $2 AND is_current`,
    [entity, id]
  ).catch(() => [])
  return Object.fromEntries(rows.map(r => [r.locale, r.slug]))
}

/** Every current slug of an entity: id -> language -> slug (the sitemap). */
export async function allLocalizedSlugs(entity: SlugEntity): Promise<Map<string, Partial<Record<Locale, string>>>> {
  const rows = await queryMany<{ entity_id: string; locale: Locale; slug: string }>(
    `SELECT entity_id, locale, slug FROM content_slugs WHERE entity = $1 AND is_current`,
    [entity]
  ).catch(() => [])
  const out = new Map<string, Partial<Record<Locale, string>>>()
  for (const r of rows) out.set(r.entity_id, { ...out.get(r.entity_id), [r.locale]: r.slug })
  return out
}

/** Paths of one record per language: its own slug where it has one, the source slug elsewhere. */
export function slugPaths(prefix: string, sourceSlug: string, slugs: Partial<Record<Locale, string>>): Partial<Record<Locale, string>> {
  return Object.fromEntries(Object.entries(slugs).map(([locale, slug]) => [locale, slugPath(prefix, slug ?? sourceSlug)]))
}

const CATALOG_HREF = /^\/(products|categories)\/([^/?#]+)(.*)$/s
const HREF_ENTITY = { products: 'product', categories: 'category' } as const

/**
 * Store links to a product or category page (`/products/<slug>...`, as owners type them in menus) moved to `locale`'s
 * own slugs: original href -> localized one, only for those that change.
 */
export async function localizeCatalogHrefs(hrefs: readonly (string | null | undefined)[], locale: Locale | null): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!locale) return out
  const wanted = new Map<SlugEntity, Set<string>>()
  for (const href of hrefs) {
    const m = href ? CATALOG_HREF.exec(href) : null
    if (!m) continue
    const entity = HREF_ENTITY[m[1] as keyof typeof HREF_ENTITY]
    wanted.set(entity, (wanted.get(entity) ?? new Set()).add(decodeSlugParam(m[2])))
  }
  if (!wanted.size) return out
  const found = new Map<string, string>()
  await Promise.all(
    [...wanted].map(async ([entity, slugs]) => {
      const { table } = contentEntity(entity)
      const rows = await queryMany<{ source: string; slug: string }>(
        `SELECT s.slug AS source, cs.slug FROM content_slugs cs JOIN ${table} s ON s.id::text = cs.entity_id
          WHERE cs.entity = $1 AND cs.locale = $2 AND cs.is_current AND s.slug = ANY($3::text[])`,
        [entity, locale, [...slugs]]
      ).catch(() => [])
      for (const r of rows) found.set(`${entity}:${r.source}`, r.slug)
    })
  )
  for (const href of hrefs) {
    const m = href ? CATALOG_HREF.exec(href) : null
    if (!m || out.has(href!)) continue
    const slug = found.get(`${HREF_ENTITY[m[1] as keyof typeof HREF_ENTITY]}:${decodeSlugParam(m[2])}`)
    if (slug) out.set(href!, `${slugPath(`/${m[1]}`, slug)}${m[3]}`)
  }
  return out
}

