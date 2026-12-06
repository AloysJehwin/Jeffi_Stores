// What the Settings page reads and changes about content translation: the content language and the store-wide status.
// Callers check scopes: `settings:write` for the language, the entities' read scopes for the status.
import { isLocale, type Locale } from '@jeffi/i18n'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { CONTENT_ENTITY_NAMES, contentEntity } from './registry'
import { CONTENT_LOCALE_KEY, getContentLocales, invalidateContentLocale } from './source'
import { storeSummary, type StoreSummary } from './admin'

/** The stored content language, only while the store still offers it and it differs from the default. */
export async function getContentLocaleSetting(): Promise<Locale | null> {
  const [store, row] = await Promise.all([
    getStoreLocales(),
    queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [CONTENT_LOCALE_KEY]).catch(() => null),
  ])
  const value = row?.value
  return isLocale(value) && value !== store.defaultLocale && store.enabled.includes(value) ? value : null
}

/** Empty or the store default clears the setting: content is then written in the default language. */
export async function setContentLocale(value: string | null | undefined): Promise<Locale | null> {
  const store = await getStoreLocales()
  const next = isLocale(value) && value !== store.defaultLocale && store.enabled.includes(value) ? value : null
  if (next) {
    await query(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [CONTENT_LOCALE_KEY, next],
    )
  } else {
    await query(`DELETE FROM site_settings WHERE key = $1`, [CONTENT_LOCALE_KEY])
  }
  invalidateContentLocale()
  return next
}

/** After the offered languages change: drop a content language the store no longer offers. */
export async function reconcileContentLocale(): Promise<void> {
  const row = await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [CONTENT_LOCALE_KEY]).catch(() => null)
  if (row?.value && (await getContentLocaleSetting()) === null) await setContentLocale(null)
}

/** Scopes that read, or change, every translated entity: what the Settings status and backfill need. */
export function contentScopes(kind: 'read' | 'write'): string[] {
  return [...new Set(CONTENT_ENTITY_NAMES.map(name => contentEntity(name).scopes[kind]))]
}

export type LocaleCoverage = { locale: Locale; ready: number; pending: number; failed: number; stale: number; human: number }
export type EntityCoverage = { entity: string; ready: number; pending: number; failed: number }
export type TranslationOverview = {
  source: Locale
  summary: StoreSummary
  locales: LocaleCoverage[]
  entities: EntityCoverage[]
}

type CountRow = { entity: string; locale: string; status: string; origin: string; n: string }

/** Pure: rows grouped by language, for the languages the store translates into, and by entity. */
export function coverageOf(rows: CountRow[], targets: readonly Locale[]): { locales: LocaleCoverage[]; entities: EntityCoverage[] } {
  const locales = new Map<string, LocaleCoverage>(targets.map(locale => [locale, { locale, ready: 0, pending: 0, failed: 0, stale: 0, human: 0 }]))
  const entities = new Map<string, EntityCoverage>(CONTENT_ENTITY_NAMES.map(entity => [entity, { entity, ready: 0, pending: 0, failed: 0 }]))
  for (const r of rows) {
    const n = Number(r.n)
    const l = locales.get(r.locale)
    if (!l) continue
    const e = entities.get(r.entity)
    if (r.status === 'ready' || r.status === 'stale') {
      l.ready += n
      if (e) e.ready += n
      if (r.status === 'stale') l.stale += n
      if (r.origin === 'human') l.human += n
    } else if (r.status === 'pending') {
      l.pending += n
      if (e) e.pending += n
    } else if (r.status === 'failed') {
      l.failed += n
      if (e) e.failed += n
    }
  }
  return { locales: [...locales.values()], entities: [...entities.values()] }
}

export async function translationOverview(): Promise<TranslationOverview> {
  const [content, summary, rows] = await Promise.all([
    getContentLocales(),
    storeSummary(),
    queryMany<CountRow>(
      `SELECT entity, locale, status, origin, count(*)::text AS n FROM content_translations GROUP BY entity, locale, status, origin`,
    ).catch(() => []),
  ])
  return { source: content.source, summary, ...coverageOf(rows, content.targets) }
}
