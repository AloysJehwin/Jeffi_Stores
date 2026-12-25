// The source side: the store's content language, its target languages, and the live source text of an entity.
import { createHash } from 'node:crypto'
import { isLocale, type Locale } from '@jeffi/i18n'
import { queryMany, queryOne } from '@/lib/shared/db'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { contentEntity, fieldSql, idColumnOf, queuedFields, type ContentEntityName, type FieldLabel } from './registry'

/** Language the store writes its content in, when it differs from the storefront default. */
export const CONTENT_LOCALE_KEY = 'content_locale'

export type ContentLocales = { source: Locale; targets: Locale[] }

/** Whitespace at the ends never changes a translation. */
export function normalizeSource(text: unknown): string {
  return typeof text === 'string' ? text.trim() : text == null ? '' : String(text).trim()
}

export function sourceHash(text: string): string {
  return createHash('sha256').update(normalizeSource(text)).digest('hex')
}

export function pickContentLocales(stored: string | null | undefined, store: { defaultLocale: Locale; enabled: Locale[] }): ContentLocales {
  const source = isLocale(stored) ? stored : store.defaultLocale
  return { source, targets: store.enabled.filter(l => l !== source) }
}

const TTL_MS = 30_000
const stored = new Map<string, { value: string | null; expiresAt: number }>()

async function storedContentLocale(): Promise<string | null> {
  const key = (await resolveTenantId()) ?? 'platform'
  const hit = stored.get(key)
  if (hit && Date.now() < hit.expiresAt) return hit.value
  const row = await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [CONTENT_LOCALE_KEY]).catch(() => null)
  const value = row?.value ?? null
  stored.set(key, { value, expiresAt: Date.now() + TTL_MS })
  return value
}

export function invalidateContentLocale(): void {
  stored.clear()
}

/** Languages an entity's rows are translated into: per-row-language entities (reviews) also go into the content language. */
export function entityTargets(entity: ContentEntityName, locales: ContentLocales): Locale[] {
  if (!locales.targets.length) return []
  return contentEntity(entity).perRowLanguage ? [locales.source, ...locales.targets] : locales.targets
}

export async function getContentLocales(): Promise<ContentLocales> {
  const store = await getStoreLocales()
  if (store.enabled.length < 2) return { source: store.defaultLocale, targets: [] }
  return pickContentLocales(await storedContentLocale(), store)
}

export type SourceRow = { id: string; values: Record<string, string>; labels?: Record<string, FieldLabel> }

/** Current source text of the given ids, live rows only. A missing id was deleted or is not live. */
export async function loadSources(entity: ContentEntityName, ids: readonly string[], opts: { liveOnly?: boolean } = {}): Promise<SourceRow[]> {
  if (!ids.length) return []
  const def = contentEntity(entity)
  if (def.source) {
    const loaded = await def.source.load(ids, { liveOnly: opts.liveOnly !== false })
    return loaded.map(r => ({ ...r, values: Object.fromEntries(Object.entries(r.values).map(([f, v]) => [f, normalizeSource(v)])) }))
  }
  const idCol = idColumnOf(entity)
  const fields = queuedFields(entity)
  const cols = fields.map(f => `${fieldSql(entity, f)} AS "${f}"`).join(', ')
  const live = opts.liveOnly === false ? '' : ` AND (${def.liveWhere})`
  const rows = await queryMany<Record<string, unknown>>(
    `SELECT "${idCol}"::text AS __id, ${cols} FROM ${def.table} WHERE "${idCol}"::text = ANY($1::text[])${live}`,
    [ids]
  )
  return rows.map(r => ({
    id: String(r.__id),
    values: Object.fromEntries(fields.map(f => [f, normalizeSource(r[f])])),
  }))
}

const GLOSSARY_LIMIT = 200

/** The store's brand names, which stay as written in every language. */
export async function brandGlossary(): Promise<string[]> {
  const rows = await queryMany<{ name: string }>(
    `SELECT name FROM brands WHERE name IS NOT NULL AND name <> '' ORDER BY name LIMIT ${GLOSSARY_LIMIT}`
  ).catch(() => [])
  return rows.map(r => r.name)
}
