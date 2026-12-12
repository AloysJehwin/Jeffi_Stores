import { queryMany, queryOne } from '@/lib/shared/db'
import { cardPropsFor, getProductCards, getProductCardsByIds } from '@/lib/catalog/product-cards'
import { listOffersByIds, offerHref } from '@/lib/catalog/product-offers'
import { VARIANT_STOCK_TOTAL_SQL } from '@/lib/queries'
import { CATEGORY, CATEGORY_LINK, contentLocaleForRequest, localizeRows, type LocalizeSpec } from '@/lib/i18n/content/overlay'
import { localizeReviews, localizedCards, readerLocale } from '@/lib/i18n/content/entities/catalog-read'
import {
  configId,
  configIds,
  configNumber,
  safeHref,
  sectionLimit,
  slidesConfig,
  spotlightConfig,
  valueStatMetrics,
  type HomepageSection,
  type SectionType,
  type SlideCard,
  type SlidesData,
  type ValueStatMetric,
} from '@/lib/catalog/homepage-sections'

type SectionShape = Pick<HomepageSection, 'type' | 'config'>

export interface CountdownDealData {
  product: any
  endsAt: string | null
}

export interface Testimonial {
  id: string
  rating: number
  title: string | null
  comment: string
  author: string
  verified: boolean
  productName: string
  productSlug: string
}

export interface CategoryTab {
  id: string
  name: string
  slug: string
  products: any[]
}

export interface ValueStat {
  metric: ValueStatMetric
  label: string
  value: number
}

// Matches productCardProps: a variant product is in stock when a variant is, a simple one by status.
const IN_STOCK_SQL = `((p.has_variants AND (${VARIANT_STOCK_TOTAL_SQL}) > 0)
  OR (NOT p.has_variants AND p.stock_status IS DISTINCT FROM 'Out of Stock'))`

const categoryTree = (root: string) => `(
  WITH RECURSIVE tree AS (
    SELECT id FROM categories WHERE id = ${root}
    UNION ALL
    SELECT c.id FROM categories c JOIN tree t ON c.parent_category_id = t.id WHERE c.is_active = true
  ) SELECT id FROM tree)`

/** The picked product, or null once its countdown has ended or the product is gone. */
export async function getCountdownDeal(
  section: SectionShape,
  gstEnabled: boolean,
  now = Date.now()
): Promise<CountdownDealData | null> {
  const productId = configId(section, 'productId')
  if (!productId) return null
  const raw = section.config?.endsAt
  const endsAt = typeof raw === 'string' && Number.isFinite(Date.parse(raw)) ? raw : null
  if (endsAt && Date.parse(endsAt) <= now) return null
  const [product] = await localizedCards(await getProductCardsByIds([productId], gstEnabled))
  return product ? { product, endsAt } : null
}

function reviewerName(first: string | null, last: string | null): string {
  const f = (first ?? '').trim()
  const l = (last ?? '').trim()
  if (!f) return 'A customer'
  return l ? `${f} ${l[0].toUpperCase()}.` : f
}

const TESTIMONIAL_PRODUCT: LocalizeSpec[] = [{ entity: 'product', id: 'product_id', columns: { name: 'product_name', slug: 'product_slug' }, fields: ['name'], slug: true }]

export async function getTestimonials(section: SectionShape): Promise<Testimonial[]> {
  const rows = await queryMany<{
    id: string
    rating: number
    title: string | null
    comment: string
    is_verified_purchase: boolean
    product_id: string
    product_name: string
    product_slug: string
    first_name: string | null
    last_name: string | null
  }>(
    `SELECT r.id, r.rating, r.title, r.comment, r.is_verified_purchase,
            p.id::text AS product_id, p.name AS product_name, p.slug AS product_slug, u.first_name, u.last_name
     FROM product_reviews r
     JOIN products p ON p.id = r.product_id AND p.is_active = true
     LEFT JOIN users u ON u.id = r.user_id
     WHERE r.is_approved = true AND r.rating >= $1 AND length(btrim(COALESCE(r.comment, ''))) >= 20
     ORDER BY r.rating DESC, r.is_verified_purchase DESC, r.created_at DESC
     LIMIT $2`,
    [configNumber(section, 'minRating', 4, 5), sectionLimit(section, 6)]
  )
  // Shown in the visitor's language: the review text, and the product's name and link.
  const [reviews, locale] = await Promise.all([readerLocale().then(l => localizeReviews(rows, l)), contentLocaleForRequest()])
  const local = await localizeRows(reviews, locale, TESTIMONIAL_PRODUCT)
  return local.map(r => ({
    id: r.id,
    rating: Number(r.rating),
    title: r.title?.trim() || null,
    comment: r.comment.trim(),
    author: reviewerName(r.first_name, r.last_name),
    verified: !!r.is_verified_purchase,
    productName: r.product_name,
    productSlug: r.product_slug,
  }))
}

/** Picked categories in the saved order, else the top-level categories with the most live products. */
export async function getCategoryTabs(section: SectionShape, gstEnabled: boolean): Promise<CategoryTab[]> {
  const tabCount = configNumber(section, 'tabs', 4, 8)
  const picked = configIds(section, 'categoryIds')
  let categories: { id: string; name: string; slug: string }[]
  if (picked.length > 0) {
    const rows = await queryMany<{ id: string; name: string; slug: string }>(
      `SELECT id, name, slug FROM categories WHERE id = ANY($1::uuid[]) AND is_active = true`,
      [picked]
    )
    const byId = new Map(rows.map(r => [r.id, r]))
    categories = picked.map(id => byId.get(id)).filter((c): c is { id: string; name: string; slug: string } => !!c)
  } else {
    categories = await queryMany<{ id: string; name: string; slug: string }>(
      `SELECT c.id, c.name, c.slug
       FROM categories c
       WHERE c.parent_category_id IS NULL AND c.is_active = true
       ORDER BY (SELECT count(*) FROM products p WHERE p.is_active = true AND p.category_id IN ${categoryTree('c.id')}) DESC,
                c.display_order ASC
       LIMIT $1`,
      [tabCount]
    )
  }
  const tabs = await Promise.all(
    (await localizeRows(categories.slice(0, tabCount), await contentLocaleForRequest(), CATEGORY)).map(async c => ({
      ...c,
      products: await localizedCards(await getProductCards({
        where: `p.is_active = true AND p.category_id IN ${categoryTree('$1::uuid')}`,
        orderBy: 'p.sales_count DESC NULLS LAST, p.created_at DESC',
        params: [c.id],
        limit: sectionLimit(section, 8),
        gstEnabled,
      })),
    }))
  )
  return tabs.filter(t => t.products.length > 0)
}

/** Picked products, else every product flagged as a bundle. */
export async function getBundles(section: SectionShape, gstEnabled: boolean): Promise<any[]> {
  const limit = sectionLimit(section, 4)
  const picked = configIds(section, 'productIds')
  if (picked.length > 0) return (await localizedCards(await getProductCardsByIds(picked, gstEnabled))).slice(0, limit)
  return localizedCards(await getProductCards({
    where: 'p.is_active = true AND p.is_bundle = true',
    orderBy: 'p.is_featured DESC, p.sales_count DESC NULLS LAST, p.created_at DESC',
    limit,
    gstEnabled,
  }))
}

/**
 * Moments a product came back, as (product_key, created_at) rows inside the window. Either signal counts:
 * - inventory stock: a quantity increase from zero or below, in inventory_transactions (purchases,
 *   returns, adjustments) or shelf_stock_transactions (shelf-managed stock);
 * - stock status: a product, variant or sub-variant flipped from Out of Stock to In/Low Stock, read from
 *   admin_audit_log, which the row-audit trigger writes on every change (it skips inventory_quantity,
 *   hence the ledgers above).
 */
function restockEvents(days: string): string {
  const since = `now() - make_interval(days => ${days})`
  return `(
    SELECT t.product_id::text AS product_key, t.created_at FROM inventory_transactions t
    WHERE t.quantity_change > 0 AND t.quantity_after - t.quantity_change <= 0 AND t.created_at > ${since}
    UNION ALL
    SELECT s.product_id::text, s.created_at FROM shelf_stock_transactions s
    WHERE s.quantity_change > 0 AND s.quantity_after - s.quantity_change <= 0 AND s.created_at > ${since}
    UNION ALL
    SELECT CASE WHEN a.entity_type = 'products' THEN a.entity_id ELSE a.metadata->>'product_id' END, a.created_at
    FROM admin_audit_log a
    WHERE a.entity_type IN ('products', 'product_variants', 'product_sub_variants')
      AND a.diff->'stock_status'->>'from' = 'Out of Stock'
      AND a.diff->'stock_status'->>'to' IN ('In Stock', 'Low Stock')
      AND a.created_at > ${since}
  )`
}

const UUID_RE = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
// Products ranked, most recently restocked first; a bound on the id list the cards query ranks.
const RESTOCKED_MAX = 1000

/**
 * In stock now after coming back within the window. Products shoppers were waiting on
 * (back-in-stock requests, wishlists) come first, then the most recent return to stock.
 */
export async function getBackInStock(section: SectionShape, gstEnabled: boolean): Promise<any[]> {
  // One pass over the window, latest first. Ranking inside the cards query rescanned the audit log once per product,
  // which held the live homepage up for ~24 s.
  const restocked = await queryMany<{ product_key: string }>(
    `SELECT r.product_key FROM ${restockEvents('$1::int')} r
     WHERE r.product_key ~* '${UUID_RE}'
     GROUP BY r.product_key
     ORDER BY max(r.created_at) DESC
     LIMIT ${RESTOCKED_MAX}`,
    [configNumber(section, 'days', 14, 90)]
  )
  if (restocked.length === 0) return []
  return localizedCards(await getProductCards({
    where: `p.is_active = true AND ${IN_STOCK_SQL} AND p.id = ANY($1::uuid[])`,
    orderBy: `((SELECT count(*) FROM back_in_stock_notify n WHERE n.product_id = p.id)
      + (SELECT count(*) FROM wishlist_items w WHERE w.product_id = p.id)) DESC,
      array_position($1::uuid[], p.id)`,
    params: [restocked.map(r => r.product_key.toLowerCase())],
    limit: sectionLimit(section, 8),
    gstEnabled,
  }))
}

/** Live counts for the picked metrics; a metric that is still zero is left out. */
export async function getValueStats(section: SectionShape): Promise<ValueStat[]> {
  const metrics = valueStatMetrics(section)
  if (metrics.length === 0) return []
  // "Orders shipped" deliberately leaves out 'granted' (digital) orders — nothing was shipped.
  const row = await queryOne<Record<ValueStatMetric, string>>(
    `SELECT
       (SELECT count(*) FROM orders WHERE shipped_at IS NOT NULL OR status IN ('shipped', 'delivered')) AS orders_shipped,
       (SELECT count(*) FROM products WHERE is_active = true) AS products,
       (SELECT count(DISTINCT lower(btrim(a.city))) FROM orders o JOIN addresses a ON a.id = o.shipping_address_id
         WHERE o.status <> 'cancelled') AS cities,
       (SELECT count(DISTINCT user_id) FROM orders WHERE status <> 'cancelled') AS customers`
  )
  return metrics.map(m => ({ ...m, value: Number(row?.[m.metric] ?? 0) })).filter(s => s.value > 0)
}

export interface SpotlightData {
  product: any
}

/** The spotlight's product card; null until one is picked or when it is no longer active. */
export async function getSpotlightProduct(section: SectionShape, gstEnabled: boolean): Promise<SpotlightData | null> {
  const { productId } = spotlightConfig(section)
  if (!productId) return null
  const [product] = await localizedCards(await getProductCardsByIds([productId], gstEnabled))
  return product ? { product } : null
}

interface SlideCategory {
  id: string
  name: string
  slug: string
  image_url: string | null
  product_image: string | null
  product_blurhash: string | null
  product_count: number
}

// Active categories with their live product count; the tree's lead product (featured, then best
// selling) supplies a picture for categories without one of their own.
async function getSlideCategories(ids: string[]): Promise<SlideCategory[]> {
  if (ids.length === 0) return []
  return queryMany<SlideCategory>(
    `WITH RECURSIVE tree AS (
       SELECT id AS root, id FROM categories WHERE id = ANY($1::uuid[]) AND is_active = true
       UNION ALL
       SELECT t.root, c.id FROM categories c JOIN tree t ON c.parent_category_id = t.id WHERE c.is_active = true
     )
     SELECT c.id, c.name, c.slug, c.image_url, top.image_url AS product_image, top.blurhash AS product_blurhash,
            (SELECT count(*)::int FROM products p WHERE p.is_active = true
               AND p.category_id IN (SELECT t.id FROM tree t WHERE t.root = c.id)) AS product_count
     FROM categories c
     LEFT JOIN LATERAL (
       SELECT pi.image_url, pi.blurhash
       FROM products p
       JOIN product_images pi ON pi.product_id = p.id
       WHERE p.is_active = true AND p.category_id IN (SELECT t.id FROM tree t WHERE t.root = c.id)
       ORDER BY p.is_featured DESC, p.sales_count DESC NULLS LAST, p.created_at DESC,
                pi.is_primary DESC, pi.display_order ASC
       LIMIT 1
     ) top ON true
     WHERE c.id = ANY($1::uuid[]) AND c.is_active = true AND c.is_draft = false`,
    [ids]
  )
}

const unique = (ids: string[]) => [...new Set(ids)]
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The section's slides with each reference resolved; anything gone, paused or empty is dropped. */
export async function getSlides(section: SectionShape, gstEnabled: boolean): Promise<SlidesData> {
  const { items, ...settings } = slidesConfig(section)
  const [offers, categories, productRows] = await Promise.all([
    listOffersByIds(unique(items.flatMap(i => (i.kind === 'offer' ? [i.offerId] : [])))),
    getSlideCategories(unique(items.flatMap(i => (i.kind === 'category' ? [i.categoryId] : [])))).then(async rows =>
      localizeRows(rows, await contentLocaleForRequest(), CATEGORY_LINK)
    ),
    getProductCardsByIds(unique(items.flatMap(i => (i.kind === 'product' ? [i.productId] : []))), gstEnabled).then(localizedCards),
  ])
  const offerById = new Map(offers.map(o => [o.id, o]))
  const categoryById = new Map(categories.map(c => [c.id, c]))
  const productById = new Map(cardPropsFor(productRows, gstEnabled).map(p => [p.id, p]))

  const base = {
    eyebrow: null,
    sub: null,
    badge: null,
    badgeClass: null,
    ctaLabel: null,
    imageCard: null,
    blurhashCard: null,
    video: null,
    videoCard: null,
    motion: 'none' as const,
  }
  const slides: SlideCard[] = []
  for (const item of items) {
    if (item.kind === 'offer') {
      const o = offerById.get(item.offerId)
      if (!o) continue
      const wide = o.image_url
        ? { image: o.image_url, blurhash: o.blurhash }
        : { image: o.image_url_mobile, blurhash: o.blurhash_mobile }
      slides.push({
        ...base,
        id: item.id,
        kind: 'offer',
        href: offerHref(o.slug),
        title: o.title,
        sub: o.subtitle,
        badge: o.badge_text,
        badgeClass: o.badge_color?.startsWith('bg-') ? o.badge_color : null,
        ctaLabel: o.cta_label,
        image: wide.image,
        blurhash: wide.blurhash,
        imageCard: o.image_url_card,
        blurhashCard: o.image_url_card ? o.blurhash_card : null,
        video: safeHref(o.video_url),
        videoCard: safeHref(o.video_url_card),
      })
    } else if (item.kind === 'category') {
      const c = categoryById.get(item.categoryId)
      if (!c || c.product_count === 0) continue
      const own = safeHref(c.image_url)
      slides.push({
        ...base,
        id: item.id,
        kind: 'category',
        href: `/categories/${encodeURIComponent(c.slug)}`,
        title: c.name,
        sub: plural(c.product_count, 'product'),
        image: own ?? c.product_image,
        blurhash: own ? null : c.product_blurhash,
      })
    } else if (item.kind === 'product') {
      const p = productById.get(item.productId)
      if (!p) continue
      slides.push({
        ...base,
        id: item.id,
        kind: 'product',
        href: `/products/${encodeURIComponent(p.slug)}`,
        title: p.name,
        eyebrow: p.brandName ?? p.categoryName,
        badge: p.mrpDiscount > 0 ? `${p.mrpDiscount}% off` : null,
        image: p.primaryImage?.image_url ?? null,
        blurhash: p.primaryImage?.blurhash ?? null,
        price: p.displayPrice,
        mrp: p.mrp,
        productId: p.id,
        productSlug: p.slug,
        product: p,
      })
    } else {
      slides.push({
        ...base,
        id: item.id,
        kind: 'custom',
        href: item.url,
        title: item.title,
        eyebrow: item.eyebrow,
        sub: item.sub,
        ctaLabel: item.ctaLabel,
        image: item.image,
        blurhash: null,
        imageCard: item.imageCard,
        video: item.video ?? null,
        videoCard: item.videoCard ?? null,
        motion: item.motion,
      })
    }
  }
  return { ...settings, slides }
}

// Keyed by section type, plus Site Builder's composed block (its data nodes, by node path).
const LOADERS: Partial<Record<SectionType | 'composed', (s: SectionShape, gstEnabled: boolean) => Promise<unknown>>> = {
  countdown_deal: (s, gst) => getCountdownDeal(s, gst),
  product_spotlight: getSpotlightProduct,
  testimonials: s => getTestimonials(s),
  category_tabs: getCategoryTabs,
  bundle_spotlight: getBundles,
  back_in_stock: getBackInStock,
  value_stats: s => getValueStats(s),
  slides: getSlides,
  composed: async (s, gst) => {
    const [{ cleanTree }, { loadComposedData }] = await Promise.all([import('@/lib/site/composed'), import('@/lib/site/composed-data')])
    return loadComposedData(cleanTree(s.config?.tree).tree, gst)
  },
}

/** Data for the section types that load their own, keyed by section id. A failing section is skipped. */
export async function loadSectionExtras(
  sections: HomepageSection[],
  gstEnabled: boolean
): Promise<Map<string, unknown>> {
  const entries = await Promise.all(
    sections.map(async s => {
      const load = LOADERS[s.type as SectionType | 'composed']
      if (!load) return null
      try {
        return [s.id, await load(s, gstEnabled)] as const
      } catch (err) {
        console.error('[homepage-extras]', s.type, err)
        return null
      }
    })
  )
  return new Map(entries.filter((e): e is readonly [string, unknown] => e !== null))
}
