// Catalog entities beyond products and categories (registry.ts spreads them in), their overlay presets and search.
// Runtime helpers live in catalog-terms.ts, catalog-slugs.ts and catalog-read.ts; this file imports no runtime code
// of the core, so the registry can load it first.
import type { ContentEntity, ContentField, FieldKind } from '../registry'
import type { LocalizeSpec } from '../overlay'
import { hasNonAsciiWord, unicodePrefixTsQuery, type TranslationClause } from '../search'

const translate = (kind: FieldKind = 'short'): ContentField => ({ policy: 'translate', kind })
const keep: ContentField = { policy: 'keep', kind: 'short' }

const PRODUCT_SCOPES = { read: 'products:read', write: 'products:write' }

export const CATALOG_ENTITIES = {
  brand: {
    table: 'brands',
    changedColumn: 'updated_at',
    liveWhere: 'is_active = true AND is_draft = false',
    scopes: { read: 'brands:read', write: 'brands:write' },
    context: 'A brand sold in an Indian online store: its tagline, story and description.',
    fields: {
      name: keep,
      tagline: translate(),
      description: translate('long'),
      story: translate('long'),
      warranty_terms: translate('long'),
      return_policy_note: translate('long'),
      meta_title: translate(),
      meta_description: translate('long'),
      seo_content: translate('html'),
    },
  },
  // Attribute, spec and option names and values, one row per distinct text (catalog-terms.ts harvests them).
  catalog_term: {
    table: 'catalog_terms',
    changedColumn: 'updated_at',
    liveWhere: 'true',
    scopes: PRODUCT_SCOPES,
    context:
      'A short product attribute of an Indian online store: a material, finish, colour, size, grade, specification name or value, or a variant option. Use the usual shop term.',
    fields: { text: translate() },
  },
  product_faq: {
    table: 'product_faqs',
    changedColumn: 'updated_at',
    liveWhere: 'published = true',
    scopes: PRODUCT_SCOPES,
    context: 'A question about a product in an Indian online store, and its answer.',
    fields: { question: translate('long'), answer: translate('long') },
  },
  category_faq: {
    table: 'category_faqs',
    changedColumn: 'updated_at',
    liveWhere: 'published = true',
    scopes: { read: 'categories:read', write: 'categories:write' },
    context: 'A question about a product category in an Indian online store, and its answer.',
    fields: { question: translate('long'), answer: translate('long') },
  },
  product_media: {
    table: 'product_media',
    changedColumn: 'updated_at',
    liveWhere: "status = 'ready' AND (COALESCE(alt, '') <> '' OR COALESCE(caption, '') <> '')",
    scopes: PRODUCT_SCOPES,
    context: 'The alt text or caption of a product photo or video in an Indian online store.',
    fields: { alt: translate(), caption: translate('long') },
  },
  review: {
    table: 'product_reviews',
    changedColumn: 'updated_at',
    liveWhere: 'is_approved = true',
    scopes: { read: 'reviews:read', write: 'reviews:write' },
    context: 'A customer review of a product bought from an Indian online store. Keep its tone; never correct, soften or shorten it.',
    fields: { title: translate(), comment: translate('long') },
    perRowLanguage: true,
  },
} satisfies Record<string, ContentEntity>

/** Entities with their own URL slug per language (catalog-slugs.ts), made from the translated name. Brands keep their
 * name, and so their slug, in every language. */
export const SLUG_ENTITIES = ['product', 'category'] as const
export type SlugEntity = (typeof SLUG_ENTITIES)[number]

export const BRAND: LocalizeSpec[] = [{ entity: 'brand' }]
export const PRODUCT_FAQ: LocalizeSpec[] = [{ entity: 'product_faq' }]
export const CATEGORY_FAQ: LocalizeSpec[] = [{ entity: 'category_faq' }]
export const PRODUCT_MEDIA: LocalizeSpec[] = [{ entity: 'product_media' }]

/** A term's id: lower case, underscores and runs of spaces as one space (thread_size = Thread Size). */
export function termId(text: string): string {
  return text.replace(/[_\s]+/g, ' ').trim().toLowerCase()
}

/** termId in SQL, for an expression. */
export const termIdSql = (expr: string) => `lower(btrim(regexp_replace(COALESCE(${expr}, ''), '[_[:space:]]+', ' ', 'g')))`

// Term ids whose translation in any language matches the tsquery at $i. Uncorrelated: Postgres runs it once.
const matchingTerms = (i: number) => `(SELECT COALESCE(array_agg(ct.entity_id), '{}') FROM content_translations ct
  WHERE ct.entity = 'catalog_term' AND ct.status IN ('ready', 'stale')
    AND to_tsvector('simple'::regconfig, COALESCE(ct.text, ''::text)) @@ to_tsquery('simple', $${i}))`

/**
 * A product whose material, finish, colour or a spec value matches the query in one of the store's languages
 * ("स्टील" finds the Steel products). Only for queries with a non-Latin word: the source text already answers the rest.
 */
export function termMatchClause(idCol: string, raw: string, startIdx: number): TranslationClause | null {
  const tsq = unicodePrefixTsQuery(raw)
  if (!tsq || !hasNonAsciiWord(raw)) return null
  const ids = matchingTerms(startIdx)
  const col = (c: string) => `${termIdSql(`tp.${c}`)} = ANY(${ids})`
  return {
    clause: `${idCol} IN (SELECT tp.id::text FROM products tp WHERE tp.is_active = true AND (
      ${col('material')} OR ${col('finish')} OR ${col('color')}
      OR EXISTS (SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(tp.specifications) = 'object' THEN tp.specifications ELSE '{}'::jsonb END) e
                  WHERE ${termIdSql('e.value')} = ANY(${ids}))))`,
    params: [tsq],
    nextIdx: startIdx + 1,
  }
}
