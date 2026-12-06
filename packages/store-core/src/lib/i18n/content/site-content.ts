// Site content (entities/site.ts): its source text for the translation queue, and the shopper's language laid over
// it. Both go through the walkers in lib/site/translatable.ts, so the keys stored are the keys looked up.
import type { Locale } from '@jeffi/i18n'
import { normalizeDoc, type PageDoc } from '@jeffi/site-blocks'
import { queryMany } from '@/lib/shared/db'
import type { StorefrontContent } from '@/lib/catalog/site-controls'
import {
  collect,
  replaceFrom,
  walkDoc,
  walkPageMeta,
  walkPolicy,
  walkSectionRow,
  walkStoreTexts,
  type PolicyLike,
  type TextField,
  type TextVisit,
} from '@/lib/site/translatable'
import { contentLocaleForRequest, localizeRows, type LocalizeSpec } from './overlay'
import type { ContentEntityName, FieldLabel, LoadedSource } from './registry'

/** The one store_text record: the storefront texts of Site Controls. */
export const STORE_TEXT_ID = 'storefront'
/** A hero_slides row as the homepage reads it (its button label is not shown there). */
export const HERO_SLIDE: LocalizeSpec[] = [{ entity: 'hero_slide', fields: ['title', 'subtitle', 'badge_text'] }]

export function toSource(id: string, fields: readonly TextField[]): LoadedSource {
  const values: Record<string, string> = {}
  const labels: Record<string, FieldLabel> = {}
  for (const f of fields) {
    if (Object.prototype.hasOwnProperty.call(values, f.key)) continue
    values[f.key] = f.text
    labels[f.key] = f.label
  }
  return { id, values, labels }
}

type WalkItem<T> = { id: string; value: T; walk: (visit: TextVisit) => T }

/** Each item with its translations put in, in one lookup for all of them. An item with none keeps its own value. */
export async function translateWalks<T>(entity: ContentEntityName, items: readonly WalkItem<T>[], locale: Locale | null): Promise<T[]> {
  if (!locale || !items.length) return items.map(i => i.value)
  const found = items.map(i => collect(i.walk))
  const keys = [...new Set(found.flatMap(f => f.map(x => x.key)))]
  if (!keys.length) return items.map(i => i.value)
  const proxies = items.map((item, i) => ({ id: item.id, ...Object.fromEntries(found[i].map(f => [f.key, f.text])) }) as Record<string, string>)
  const out = await localizeRows(proxies, locale, [{ entity, fields: keys }])
  return items.map((item, i) => {
    if (out[i] === proxies[i]) return item.value
    const hits = new Map<string, string>()
    for (const f of found[i]) if (out[i][f.key] !== proxies[i][f.key]) hits.set(f.key, out[i][f.key])
    return hits.size ? item.walk(replaceFrom(hits)) : item.value
  })
}

// ── Page-builder pages (site_pages) ──────────────────────────────────────────────────────────────

// SEO stays out: shoppers never read site_pages.seo.
const pageWalk = (p: { title: string | null; doc: PageDoc }) => (visit: TextVisit) => ({ title: walkPageMeta({ title: p.title }, visit).title, doc: walkDoc(p.doc, visit) })

export async function loadSitePages(ids: readonly string[]): Promise<LoadedSource[]> {
  const rows = await queryMany<{ id: string; title: string | null; published_doc: PageDoc }>(
    `SELECT id::text AS id, title, published_doc FROM site_pages WHERE id::text = ANY($1::text[])`,
    [ids]
  )
  return rows.map(r => toSource(r.id, collect(pageWalk({ title: r.title, doc: normalizeDoc(r.published_doc) }))))
}

/** A published page (its blocks and title) in the shopper's language. */
export async function localizeSitePage<P extends { id: string; doc: PageDoc; title: string | null }>(page: P, locale: Locale | null): Promise<P> {
  const [out] = await translateWalks('site_page', [{ id: page.id, value: page, walk: v => ({ ...page, ...pageWalk(page)(v) }) }], locale)
  return out
}

/** Several published documents at once (the homepage pipeline's). */
export function localizeSiteDocs<D extends { id: string; doc: PageDoc }>(docs: readonly D[], locale: Locale | null): Promise<D[]> {
  return translateWalks('site_page', docs.map(d => ({ id: d.id, value: d, walk: v => ({ ...d, doc: walkDoc(d.doc, v) }) })), locale)
}

// ── Homepage tables (Site Builder off) ───────────────────────────────────────────────────────────

type SectionRow = { id: string; type: string; title: string | null; subtitle: string | null; eyebrow: string | null; cta_label: string | null; config: unknown }

export async function loadSectionRows(ids: readonly string[], opts?: { liveOnly: boolean }): Promise<LoadedSource[]> {
  const rows = await queryMany<SectionRow>(
    `SELECT id::text AS id, type, title, subtitle, eyebrow, cta_label, config FROM homepage_sections
      WHERE id::text = ANY($1::text[])${opts?.liveOnly === false ? '' : ' AND is_active = true'}`,
    [ids]
  )
  return rows.map(r => toSource(r.id, collect(v => walkSectionRow(r, v))))
}

export function localizeSectionRows<S extends { id: string; type?: string; config?: unknown }>(rows: readonly S[], locale: Locale | null): Promise<S[]> {
  return translateWalks('homepage_section', rows.map(r => ({ id: String(r.id), value: r, walk: v => walkSectionRow(r, v) })), locale)
}

// ── Store texts (Site Controls) ──────────────────────────────────────────────────────────────────

async function storefrontContent(): Promise<StorefrontContent> {
  const { getStorefrontContent } = await import('@/lib/catalog/site-controls')
  return getStorefrontContent()
}

export async function storeTextIds(): Promise<string[]> {
  const content = await storefrontContent()
  return collect(v => walkStoreTexts(content, v)).length ? [STORE_TEXT_ID] : []
}

export async function loadStoreTexts(ids: readonly string[]): Promise<LoadedSource[]> {
  if (!ids.includes(STORE_TEXT_ID)) return []
  const content = await storefrontContent()
  return [toSource(STORE_TEXT_ID, collect(v => walkStoreTexts(content, v)))]
}

export async function localizeStorefrontContent<T extends StorefrontContent>(content: T, locale: Locale | null): Promise<T> {
  const [out] = await translateWalks('store_text', [{ id: STORE_TEXT_ID, value: content, walk: v => walkStoreTexts(content, v) }], locale)
  return out
}

/** The storefront texts as this request's shopper reads them. */
export async function shopperStorefrontContent(): Promise<StorefrontContent> {
  const [content, locale] = await Promise.all([storefrontContent(), contentLocaleForRequest()])
  return localizeStorefrontContent(content, locale)
}

// ── After a save (the cron's sweep finds these too, later) ───────────────────────────────────────

/** Site Controls keys whose text is a store_text field. */
export const STORE_TEXT_SETTINGS = new Set(['storefront_about_copy', 'meta_tagline', 'meta_description', 'business_hours', 'storefront_stats_json'])

export async function queueStoreTextTranslations(keys: readonly string[]): Promise<void> {
  if (!keys.some(k => STORE_TEXT_SETTINGS.has(k))) return
  const { translateAfterSave } = await import('./job')
  await translateAfterSave('store_text', [STORE_TEXT_ID])
}

/**
 * After a change to the settings a policy is built from (its template changes only with a release, which the sweep
 * re-plans): every policy, when the store translates policies at all. A store that never did gets them from the
 * backfill, where it sees the price first. Only the lines whose text changed are sent.
 */
export async function queuePolicyTranslations(keys: readonly string[]): Promise<void> {
  const { POLICY_INPUT_KEYS, invalidateStorePolicies } = await import('@/lib/legals/store-policies')
  if (!keys.some(k => POLICY_INPUT_KEYS.includes(k))) return
  invalidateStorePolicies()
  const known = await queryMany<{ one: number }>(`SELECT 1 AS one FROM content_translations WHERE entity = 'store_policy' LIMIT 1`)
  if (!known.length) return
  const { translateAfterSave } = await import('./job')
  await translateAfterSave('store_policy', await policyIds())
}

/** Everything a Site Controls save can change: the store texts and the policies. */
export async function queueSettingTranslations(keys: readonly string[]): Promise<void> {
  await queueStoreTextTranslations(keys)
  await queuePolicyTranslations(keys)
}

/** The live homepage sections and slides, after a publish: only text that changed is sent. */
export async function queueHomepageTranslations(): Promise<void> {
  const [sections, slides] = await Promise.all([
    queryMany<{ id: string }>(`SELECT id::text AS id FROM homepage_sections WHERE is_active = true`),
    queryMany<{ id: string }>(`SELECT id::text AS id FROM hero_slides WHERE is_active = true`),
  ])
  const { translateAfterSave } = await import('./job')
  await translateAfterSave('homepage_section', sections.map(r => r.id))
  await translateAfterSave('hero_slide', slides.map(r => r.id))
}

// ── Policies (generated from templates with the store's identity) ────────────────────────────────

async function storePolicies() {
  const { getStorePolicies } = await import('@/lib/legals/store-policies')
  return getStorePolicies()
}

export async function policyIds(): Promise<string[]> {
  return (await storePolicies()).map(p => p.slug)
}

export async function loadPolicies(ids: readonly string[]): Promise<LoadedSource[]> {
  const wanted = new Set(ids)
  return (await storePolicies()).filter(p => wanted.has(p.slug)).map(p => toSource(p.slug, collect(v => walkPolicy(p, v))))
}

export function localizePolicies<P extends PolicyLike>(list: readonly P[], locale: Locale | null): Promise<P[]> {
  return translateWalks('store_policy', list.map(p => ({ id: p.slug, value: p, walk: v => walkPolicy(p, v) })), locale)
}

/** The store's policies as this request's shopper reads them; `locale`: an explicit ?locale= (the app). */
export async function shopperPolicies(locale?: string | null) {
  const [list, shown] = await Promise.all([storePolicies(), contentLocaleForRequest(locale)])
  return localizePolicies(list, shown)
}

export async function shopperPolicyBySlug(slug: string, locale?: string | null) {
  const policy = (await storePolicies()).find(p => p.slug === slug)
  return policy ? (await localizePolicies([policy], await contentLocaleForRequest(locale)))[0] : undefined
}

// ── Admin: what each editor's Translations card offers ───────────────────────────────────────────

export type SiteTranslationScope = 'pages' | 'homepage' | 'store'
export type SiteTranslationTarget = {
  entity: ContentEntityName
  id: string
  /** Page key, section type, 'slide', 'store' or 'policy'. */
  kind: string
  title: string | null
  surface?: string
  audience?: string
  page?: string
  slug?: string
}

export async function siteTranslationTargets(scope: SiteTranslationScope): Promise<SiteTranslationTarget[]> {
  if (scope === 'pages') {
    const rows = await queryMany<{ id: string; audience: string; surface: string; page_key: string; slug: string; title: string | null }>(
      `SELECT id::text AS id, audience, surface, page_key, slug, title FROM site_pages
        ORDER BY audience DESC, (page_key = 'home') DESC, page_key, slug, surface`
    ).catch(() => [])
    return rows.map(r => ({ entity: 'site_page', id: r.id, kind: r.page_key, title: r.title, surface: r.surface, audience: r.audience, page: r.page_key, slug: r.slug }))
  }
  if (scope === 'homepage') {
    const [sections, slides] = await Promise.all([
      queryMany<{ id: string; type: string; title: string | null; surface: string; page: string; audience: string }>(
        `SELECT id::text AS id, type, title, surface, page, audience FROM homepage_sections WHERE is_active = true
          ORDER BY audience DESC, page, surface, display_order`
      ).catch(() => []),
      queryMany<{ id: string; title: string | null; surface: string; audience: string }>(
        `SELECT id::text AS id, title, surface, audience FROM hero_slides WHERE is_active = true ORDER BY audience DESC, surface, display_order`
      ).catch(() => []),
    ])
    return [
      ...sections.map(s => ({ entity: 'homepage_section' as const, id: s.id, kind: s.type, title: s.title, surface: s.surface, audience: s.audience, page: s.page })),
      ...slides.map(s => ({ entity: 'hero_slide' as const, id: s.id, kind: 'slide', title: s.title, surface: s.surface, audience: s.audience })),
    ]
  }
  const policies = await storePolicies().catch(() => [])
  return [
    { entity: 'store_text', id: STORE_TEXT_ID, kind: 'store', title: null },
    ...policies.map(p => ({ entity: 'store_policy' as const, id: p.slug, kind: 'policy', title: p.title })),
  ]
}
