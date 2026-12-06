// Catalog reads in the visitor's language: the product page, cards with attributes, filter facets, link slugs and
// customer reviews. Run outside cached loaders (overlay.ts says why).
import type { Locale } from '@jeffi/i18n'
import { currentApp } from '@/lib/service-routing'
import { PRODUCT_CARD, PRODUCT_PAGE, contentLocaleForRequest, localizeOne, localizeRows, type LocalizeSpec } from '../overlay'
import { getContentLocales } from '../source'
import { detectScriptLocale } from '../language'
import { PRODUCT_FAQ, PRODUCT_MEDIA, type SlugEntity } from './catalog'
import { termLabel, termRecord, termTranslations } from './catalog-terms'

type Row = Record<string, any>

const PRODUCT_TERM_COLUMNS = ['material', 'finish', 'color', 'size', 'grade', 'pack_size', 'safety_rating', 'variant_type', 'sub_variant_type']

const objectEntries = (v: unknown): [string, unknown][] => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : [])

/** Every attribute text a product page shows: columns, spec names and values, variant and option names. Pure. */
export function productTermTexts(p: Row): string[] {
  const out: unknown[] = PRODUCT_TERM_COLUMNS.map(c => p[c])
  if (Array.isArray(p.target_audience)) out.push(...p.target_audience)
  for (const [key, value] of objectEntries(p.specifications)) out.push(key, ...(Array.isArray(value) ? value : [value]))
  for (const v of Array.isArray(p.product_variants) ? p.product_variants : []) {
    out.push(v?.variant_type, v?.variant_name, v?.sub_variant_type)
    for (const [key, value] of objectEntries(v?.attributes)) out.push(key, value)
    for (const s of Array.isArray(v?.sub_variants) ? v.sub_variants : []) {
      out.push(s?.sub_variant_name)
      for (const [key, value] of objectEntries(s?.attributes)) out.push(key, value)
    }
  }
  return out.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
}

/**
 * The product with its display-only attribute texts translated: the columns and variant and option names. Spec names
 * and values stay raw (the spec groups match known keys) and are translated at render from `term_labels`. Pure.
 */
export function withProductTerms<T extends Row>(p: T, terms: ReadonlyMap<string, string>): T {
  if (!terms.size) return p
  const tl = (v: unknown) => (typeof v === 'string' && v ? termLabel(terms, v) : v)
  const out: Row = { ...p }
  for (const c of PRODUCT_TERM_COLUMNS) if (c in out) out[c] = tl(out[c])
  if (Array.isArray(out.target_audience)) out.target_audience = out.target_audience.map(tl)
  if (Array.isArray(out.product_variants)) {
    out.product_variants = out.product_variants.map((v: Row) => ({
      ...v,
      variant_type: tl(v?.variant_type),
      variant_name: tl(v?.variant_name),
      sub_variant_type: tl(v?.sub_variant_type),
      ...(Array.isArray(v?.sub_variants) ? { sub_variants: v.sub_variants.map((s: Row) => ({ ...s, sub_variant_name: tl(s?.sub_variant_name) })) } : {}),
    }))
  }
  return out as T
}

/** The product page row in `locale`: text, category and parent, FAQs, media captions and attribute texts. */
export async function localizeProductPage<T extends Row>(product: T | null, locale: Locale | null): Promise<T | null> {
  if (!product || !locale) return product
  const [row, faqs, media, terms] = await Promise.all([
    localizeOne(product, locale, PRODUCT_PAGE),
    Array.isArray(product.faqs) ? localizeRows(product.faqs, locale, PRODUCT_FAQ) : Promise.resolve(product.faqs),
    Array.isArray(product.media) ? localizeRows(product.media, locale, PRODUCT_MEDIA) : Promise.resolve(product.media),
    termTranslations(productTermTexts(product), locale),
  ])
  const out: Row = withProductTerms({ ...row!, faqs, media }, terms)
  if (!('faqs' in product)) delete out.faqs
  if (!('media' in product)) delete out.media
  return { ...out, term_labels: termRecord(terms) } as unknown as T
}

type FacetValue = { value: string; count: number; label?: string }
type Facets = {
  colors: FacetValue[]
  grades: FacetValue[]
  materials: FacetValue[]
  finishes: FacetValue[]
  compliances: FacetValue[]
  variantTypes: FacetValue[]
  variantValues: FacetValue[]
  specFacets: { key: string; label?: string; values: FacetValue[] }[]
}

const FACET_LISTS = ['colors', 'grades', 'materials', 'finishes', 'compliances', 'variantTypes', 'variantValues'] as const

/**
 * Facets with a translated `label` beside each raw `value`: filters, URLs and counts keep matching the raw value.
 * The facets themselves come from a cached read and are never changed.
 */
export async function labelFacets<T extends Facets>(facets: T, locale: Locale | null): Promise<T> {
  if (!locale) return facets
  const texts = [
    ...FACET_LISTS.flatMap(k => (facets[k] ?? []).map(v => v.value)),
    ...(facets.specFacets ?? []).flatMap(s => [s.key, ...s.values.map(v => v.value)]),
  ]
  const terms = await termTranslations(texts, locale)
  if (!terms.size) return facets
  const label = (v: FacetValue): FacetValue => {
    const l = termLabel(terms, v.value)
    return l === v.value ? v : { ...v, label: l }
  }
  const out: Row = { ...facets }
  for (const k of FACET_LISTS) if (Array.isArray(facets[k])) out[k] = facets[k].map(label)
  out.specFacets = (facets.specFacets ?? []).map(s => {
    const l = termLabel(terms, s.key)
    return { ...s, ...(l === s.key ? {} : { label: l }), values: s.values.map(label) }
  })
  return out as T
}

/**
 * The language a reader of customer text wants: the request's language when the store offers it, the content
 * language included (a Tamil review is translated for an English reader too). Null on staff apps and one-language stores.
 */
export async function readerLocale(explicit?: string | null): Promise<Locale | null> {
  const overlay = await contentLocaleForRequest(explicit)
  if (overlay) return overlay
  const app = currentApp()
  if (app === 'admin' || app === 'controller') return null
  const { source, targets } = await getContentLocales().catch(() => ({ source: null, targets: [] as Locale[] }))
  return targets.length ? source : null
}

const REVIEW: LocalizeSpec[] = [{ entity: 'review' }]

export type ReviewText = { title?: string | null; comment?: string | null }

/**
 * Reviews in the reader's language. A translated review keeps the author's words in `original_title` and
 * `original_comment` and names their language in `translated_from`, for the "Show original" toggle.
 */
export async function localizeReviews<T extends Row & ReviewText>(reviews: readonly T[], locale: Locale | null): Promise<T[]> {
  if (!locale || !reviews.length) return reviews as T[]
  const localized = await localizeRows(reviews, locale, REVIEW)
  return localized.map((row, i) => {
    const original = reviews[i]
    if (row === original) return row
    const from = detectScriptLocale(`${original.title ?? ''} ${original.comment ?? ''}`)
    // Written in the reader's language after all (edited since it was translated): the author's words.
    if (!from || from === locale) return original
    return { ...row, original_title: original.title ?? null, original_comment: original.comment ?? null, translated_from: from }
  })
}

/** The request language's own slug of each record (link targets), by id; a record without one keeps its own. */
export async function linkSlugs(
  entity: SlugEntity,
  rows: readonly { id?: string | null; slug?: string | null }[],
  locale: Locale | null
): Promise<Map<string, string>> {
  const items = rows.flatMap(r => (r.id && r.slug ? [{ id: String(r.id), slug: r.slug }] : []))
  const out = await localizeRows(items, locale, [{ entity, slug: true, fields: [] }])
  return new Map(out.map(r => [r.id, r.slug]))
}

/** Product cards with their attribute columns (material, finish, colour ...) translated too: compare tables. */
export async function localizeProductCards<T extends Row>(rows: readonly T[], locale: Locale | null): Promise<T[]> {
  if (!locale || !rows.length) return rows as T[]
  const [cards, terms] = await Promise.all([
    localizeRows(rows, locale, PRODUCT_CARD),
    termTranslations(rows.flatMap(r => PRODUCT_TERM_COLUMNS.map(c => r[c])), locale),
  ])
  return terms.size ? cards.map(c => withProductTerms(c, terms)) : cards
}

/** Card rows (getProductCards and the like) in the request's language: for routes and pages, never cached loaders. */
export async function localizedCards<T extends Row>(rows: readonly T[], explicit?: string | null): Promise<T[]> {
  return rows.length ? localizeRows(rows, await contentLocaleForRequest(explicit), PRODUCT_CARD) : (rows as T[])
}

const LINE_PRODUCT: LocalizeSpec[] = [{ entity: 'product', at: 'products', fields: ['name'], slug: true }]

/**
 * Rows holding their product under `products` (cart lines, wishlist items) in the request's language: the product's
 * name and slug, and the line's variant and option names.
 */
export async function localizeLineItems<T extends Row>(rows: readonly T[], explicit?: string | null): Promise<T[]> {
  if (!rows.length) return rows as T[]
  const locale = await contentLocaleForRequest(explicit)
  if (!locale) return rows as T[]
  const [lines, terms] = await Promise.all([
    localizeRows(rows, locale, LINE_PRODUCT),
    termTranslations(rows.flatMap(r => [r.variant?.variant_name, r.sub_variant?.sub_variant_name]), locale),
  ])
  if (!terms.size) return lines
  return lines.map(r => ({
    ...r,
    ...(typeof r.variant?.variant_name === 'string' ? { variant: { ...r.variant, variant_name: termLabel(terms, r.variant.variant_name) } } : {}),
    ...(typeof r.sub_variant?.sub_variant_name === 'string'
      ? { sub_variant: { ...r.sub_variant, sub_variant_name: termLabel(terms, r.sub_variant.sub_variant_name) } }
      : {}),
  }))
}
