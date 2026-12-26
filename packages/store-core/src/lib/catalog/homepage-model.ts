import { getTranslations } from 'next-intl/server'
import { queryMany } from '@/lib/shared/db'
import { heroSlideHref } from '@/lib/catalog/hero-slides'
import {
  VARIANT_MIN_PRICE_INCL_GST_SQL,
  VARIANT_MIN_PRICE_EX_GST_SQL,
  soldAsSql,
  VARIANT_MIN_MRP_SQL,
  VARIANT_STOCK_TOTAL_SQL,
  PRIOR_PRICE_SQL,
  UNITS_SOLD_SQL,
} from '@/lib/queries'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { getHost } from '@/lib/tenancy/get-host'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { getStorefrontContent, getFeatureFlags, getStoreIdentity } from '@/lib/catalog/site-controls'
import {
  AUDIENCE_COLUMN_SQL,
  SURFACE_COLUMN_SQL,
  getAudienceSections,
  getFeedSection,
  buildProductRowSql,
  planDataNeeds,
  planProductRows,
} from '@/lib/catalog/homepage-data'
import { loadSectionExtras } from '@/lib/catalog/homepage-extras'
import { getHomepagePlan, planAllowsAudience, planAllowsType } from '@/lib/catalog/homepage-plan'
import { HOME_FEED_BLOCK_ID, homeFeedConfig, type HomeFeedConfig } from '@/lib/catalog/home-feed-config'
import {
  businessSectionPublic,
  slidesForSurface,
  productRowKey,
  rowAudience,
  rowPage,
  sectionAspect,
  sectionLimit,
  sectionPlacement,
  copyDefaultsFor,
  defaultAboutCopy,
  ABOUT_STAT_KEYS,
  honestTrustTiles,
  resolveAboutStats,
  tileDefaultsFor,
  sectionLayout,
  safeHref,
  justLandedDays,
  launchedWithin,
  motionHeroIntervalMs,
  motionHeroSlides,
  rewardsGamePublic,
  spotlightConfig,
  storyGroups,
  LEGACY_APP_HIDDEN_TYPES,
  SECTION_TYPES,
  visibleSections,
  type HomepageAudience,
  type HomepagePage,
  type HomepageSection,
  type HomepageSurface,
  type ProductSource,
  type SectionCopy,
  type SectionLayout,
  type SectionPlacement,
  type SectionType,
} from '@/lib/catalog/homepage-sections'
import { listActiveOffers, listOffersByIds } from '@/lib/catalog/product-offers'
import { cardPropsFor, type CardProps } from '@/lib/catalog/product-card-props'
import type { CategoryTab, CountdownDealData, SpotlightData } from '@/lib/catalog/homepage-extras'
import type { ProductOffer } from '@/lib/catalog/product-offers-shared'
import type { HomepageDraftState } from '@/lib/catalog/homepage-draft'
import { publicProducts } from '@/lib/catalog/public-product'
import { siteLayoutState } from '@/lib/site/store'
import { cachedStoreRead } from '@/lib/cache/scope'
import { SHELL, cachedProductRow } from '@/lib/catalog/catalog-cache'
import { CATEGORY, PRODUCT_CARD, contentLocaleForRequest, localizeGroups, localizeRows, type LocalizeSpec } from '@/lib/i18n/content/overlay'
import { applyLinkSlugs, linkSlugs } from '@/lib/i18n/content/entities/catalog-read'
import { HERO_SLIDE, localizeSectionRows, localizeStorefrontContent } from '@/lib/i18n/content/site-content'
import type { Locale } from '@jeffi/i18n'
import { OFFER } from '@/lib/i18n/content/entities/commerce'

// The fallback hero's slides are categories (getHeroSlides); admin slides carry no category_id and are left alone.
const LEGACY_HERO: LocalizeSpec[] = [{ entity: 'category', id: 'category_id', fields: ['name'] }]

/** What each home section reads (SectionRenderer's data prop). */
export interface SectionData {
  heroSlides: any[]
  offers: ProductOffer[]
  mainCategories: any[]
  topBrands: any[]
  categoryShowcase: any[]
  dealOfTheDay: any[]
  productRows: Map<string, any[]>
  freeShippingThreshold: number
  gstEnabled: boolean
  codEnabled?: boolean
  /** The flagship's own copy and pictures for empty fields; every other store gets neutral ones. */
  flagshipCopy?: boolean
  /** A store abroad's defaults make no Indian claims. */
  isIndia?: boolean
  stats: { value: string; label: string }[]
  aboutCopy: string
  storeName: string
  businessLandingUrl: string
  businessSignupUrl: string
  /** Per-section data for the section types that load their own (loadSectionExtras). */
  extras: Map<string, unknown>
}

export interface HomeModel {
  /** The homepage served: a business request gets the store's until a business one is published. */
  audience: HomepageAudience
  sections: HomepageSection[]
  data: SectionData
}

// One SELECT list for featured / new-arrivals / best-sellers; only WHERE and ORDER BY differ.
async function getProductsForSource(
  source: ProductSource,
  limit: number,
  categorySlug: string | null,
  gstEnabled: boolean
) {
  const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL
  const sql = buildProductRowSql(source, categorySlug, {
    minPriceSql: MIN_PRICE_SQL,
    soldAsSql: soldAsSql(gstEnabled),
    variantStockTotalSql: VARIANT_STOCK_TOTAL_SQL,
    variantMinMrpSql: VARIANT_MIN_MRP_SQL,
    totalSoldSql: UNITS_SOLD_SQL,
  })
  const params: unknown[] = [limit]
  if (source === 'category' && categorySlug) params.push(categorySlug)
  return publicProducts(await queryMany(sql, params))
}

async function getMainCategories() {
  return queryMany(`
    SELECT * FROM categories
    WHERE parent_category_id IS NULL AND is_active = true
    ORDER BY display_order ASC
    LIMIT 8
  `)
}

async function getHeroSlides(surface: HomepageSurface, audience: HomepageAudience, draftSlides?: any[]) {
  // Admin-managed hero_slides first; each carries its own copy, image and CTA link. Active is
  // filtered after the surface is picked so an app with only paused slides doesn't borrow the web's.
  const slides =
    draftSlides ??
    (await queryMany<any>(
      `SELECT id, title, subtitle, badge_text, badge_color, image_url, image_url_mobile, blurhash, blurhash_mobile,
            video_url, cta_url, filter_category, filter_brand, filter_grade, filter_material, filter_min_price,
            filter_max_price, filter_in_stock, filter_on_sale, is_active, ${SURFACE_COLUMN_SQL('h')}, ${AUDIENCE_COLUMN_SQL('h')}
       FROM hero_slides h ORDER BY display_order ASC, created_at ASC`
    ))
  const managed = slidesForSurface(slides.filter(s => rowAudience(s) === audience), surface).filter(s => s.is_active)
  if (managed.length > 0) {
    return managed.map(s => ({
      id: s.id,
      title: s.title,
      subtitle: s.subtitle,
      badge_text: s.badge_text,
      badge_color: s.badge_color,
      image_url: s.image_url,
      image_url_mobile: s.image_url_mobile,
      blurhash: s.blurhash,
      blurhash_mobile: s.blurhash_mobile,
      video_url: safeHref(s.video_url),
      href: heroSlideHref(s),
    }))
  }

  // Legacy fallback: 4 parent categories, shuffled deterministically per day. category_id carries the name's translation and link slug.
  const all = await queryMany<{
    category_id: string
    name: string
    slug: string
    hero_image_mobile: string | null
    hero_image_desktop: string | null
  }>(`
    SELECT id::text AS category_id, name, slug, hero_image_mobile, hero_image_desktop
    FROM categories
    WHERE parent_category_id IS NULL AND is_active = true
    ORDER BY display_order ASC
  `)

  const daySeed = Math.floor(Date.now() / 86_400_000)
  function mulberry32(seed: number) {
    return () => {
      seed |= 0
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const rng = mulberry32(daySeed)
  const shuffled = [...all]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled.slice(0, 4)
}

/** Hero slides in the visitor's language: managed slides by their own rows, the legacy fallback by category name. */
function localizeHero(slides: Record<string, unknown>[], locale: Locale | null) {
  const legacy = slides.length > 0 && !('title' in slides[0])
  return localizeRows(slides, locale, legacy ? LEGACY_HERO : HERO_SLIDE)
}

async function getTopBrands() {
  return queryMany<{ id: string; name: string; slug: string; logo_url: string | null; product_count: number }>(`
    SELECT b.id, b.name, b.slug, b.logo_url, COUNT(p.id)::int AS product_count
    FROM brands b
    JOIN products p ON p.brand_id = b.id AND p.is_active = true
    GROUP BY b.id, b.name, b.slug, b.logo_url
    HAVING COUNT(p.id) >= 2
    ORDER BY COUNT(p.id) DESC
    LIMIT 8
  `)
}

async function getDealOfTheDay(gstEnabled: boolean) {
  const MIN_PRICE_SQL = gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL
  return queryMany(`
    SELECT p.*,
      json_build_object('id', c.id, 'name', c.name, 'slug', c.slug) AS categories,
      json_build_object('id', b.id, 'name', b.name) AS brands,
      COALESCE(
        (SELECT json_agg(pi ORDER BY pi.display_order)
         FROM product_images pi WHERE pi.product_id = p.id),
        '[]'::json
      ) AS product_images,
      ${VARIANT_STOCK_TOTAL_SQL} AS variant_stock_total,
      ${MIN_PRICE_SQL} AS variant_min_price,
      ${soldAsSql(gstEnabled)} AS sold_as,
      ${VARIANT_MIN_MRP_SQL} AS variant_min_mrp, ${PRIOR_PRICE_SQL} AS prior_price
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN brands b ON p.brand_id = b.id
    WHERE p.is_active = true AND p.is_featured = true
    ORDER BY RANDOM()
    LIMIT 4
  `).then(publicProducts)
}

async function getFreeShippingThreshold() {
  // Same setting checkout/shipping uses, so the homepage matches the real threshold.
  const { getDeliverySettings } = await import('@/lib/shipping/delivery-settings')
  const { freeThreshold } = await getDeliverySettings()
  return freeThreshold
}

async function getCategoryShowcase(gstEnabled: boolean) {
  const categories = await queryMany<{ id: string; name: string; slug: string }>(`
    SELECT c.id, c.name, c.slug FROM categories c
    JOIN categories sub ON sub.parent_category_id = c.id
    JOIN products p ON p.category_id = sub.id AND p.is_active = true
    WHERE c.parent_category_id IS NULL AND c.is_active = true
    GROUP BY c.id, c.name, c.slug
    HAVING COUNT(p.id) >= 2
    ORDER BY COUNT(p.id) DESC LIMIT 4
  `)
  const result = await Promise.all(
    categories.map(async cat => {
      const products = await queryMany(
        `
      SELECT p.id, p.name, p.slug, p.has_variants,
        p.base_price, p.price_ex_gst, p.discount_pct, p.category_id,
        (SELECT json_agg(json_build_object('image_url', pi2.image_url, 'thumbnail_url', pi2.thumbnail_url))
          FROM product_images pi2 WHERE pi2.product_id = p.id LIMIT 1) AS product_images,
        ${gstEnabled ? VARIANT_MIN_PRICE_INCL_GST_SQL : VARIANT_MIN_PRICE_EX_GST_SQL} AS variant_min_price,
        ${soldAsSql(gstEnabled)} AS sold_as
      FROM products p
      JOIN categories sub ON p.category_id = sub.id AND sub.parent_category_id = $1
      WHERE p.is_active = true
      ORDER BY p.is_featured DESC, p.created_at DESC
      LIMIT 5
    `,
        [cat.id]
      )
      return { ...cat, products: publicProducts(products) }
    })
  )
  return result.filter(c => c.products.length >= 2)
}

export interface PageModelOptions {
  surface?: HomepageSurface
  page?: HomepagePage
  /** `business` asks for the business homepage; see HomeModel.audience for what is served. */
  audience?: HomepageAudience
  /** An app build from before per-surface layouts: it gets the website layout minus the types it can't render. */
  legacyClient?: boolean
  /** Admin preview: render this homepage draft's sections and slides instead of live. */
  draft?: HomepageDraftState | null
}

/**
 * With Site Builder on, the published documents stand in for the homepage tables (the same way a preview's rows do);
 * an explicit draft (a preview) wins.
 */
async function withSite<T extends Pick<PageModelOptions, 'surface' | 'draft'>>(opts: T, locale: Locale | null = null): Promise<T> {
  if (opts.draft) return opts
  const site = await siteLayoutState(opts.surface ?? 'web', locale).catch(() => null)
  return site ? { ...opts, draft: site } : opts
}

/**
 * The sections a shopper reads, in their language: Site Builder's come translated with their documents, the homepage
 * table's rows are laid over here. A preview (an explicit draft) keeps the store's own words.
 */
async function shopperSections(opts: PageModelOptions) {
  const locale = opts.draft ? null : await contentLocaleForRequest()
  const resolved = await withSite(opts, locale)
  const served = await resolveWith(resolved)
  const sections = resolved.draft ? served.sections : await localizeSectionRows(served.sections, locale)
  return { resolved, audience: served.audience, sections }
}

/**
 * The sections a page shows and the homepage they come from, minus the types the tenant's plan
 * doesn't include (the B2B portal's sections and the business homepage itself are Pro+, say).
 */
export async function resolvePageSections(opts: PageModelOptions = {}): Promise<{ audience: HomepageAudience; sections: HomepageSection[] }> {
  return resolveWith(await withSite(opts))
}

async function resolveWith({
  surface = 'web',
  page = 'home',
  audience = 'store',
  legacyClient = false,
  draft,
}: PageModelOptions = {}): Promise<{ audience: HomepageAudience; sections: HomepageSection[] }> {
  const plan = await getHomepagePlan()
  const served = await getAudienceSections(
    surface,
    page,
    planAllowsAudience(plan, audience) ? audience : 'store',
    draft?.sections
  )
  return {
    audience: served.audience,
    sections: served.sections.filter(
      // Plans limit homepage section types; Site Builder content blocks are on every plan.
      s => (!SECTION_TYPES.includes(s.type) || planAllowsType(plan, s.type)) && !(legacyClient && LEGACY_APP_HIDDEN_TYPES.has(s.type))
    ),
  }
}

/** The endless feed after the store homepage's sections: its settings and its own words. */
export interface HomeFeedSettings {
  config: HomeFeedConfig
  /** Shown above the first row; null keeps the feed without a heading. */
  title: string | null
  /** The button at the end of the feed; nulls keep the built-in one. */
  endLabel: string | null
  endHref: string | null
  /** The Site Builder block to select; the shared id when the draft has none yet. */
  blockId: string
}

/**
 * The feed as a homepage shows it, or null when it is off. Its own section decides (switch, schedule and settings); a
 * layout without one follows the Site Controls switch.
 */
export async function homeFeedSettings(opts: Pick<PageModelOptions, 'surface' | 'draft'> = {}): Promise<HomeFeedSettings | null> {
  const locale = opts.draft ? null : await contentLocaleForRequest()
  const { draft } = await withSite(opts, locale)
  const own = await getFeedSection(opts.surface ?? 'web', draft?.sections)
  if (!own) {
    if (!(await getStorefrontContent()).homeFeedEnabled) return null
    return { config: homeFeedConfig(null), title: null, endLabel: null, endHref: null, blockId: HOME_FEED_BLOCK_ID }
  }
  if (!visibleSections([own]).length) return null
  const config = homeFeedConfig(own)
  if (!config.kinds.length) return null
  const [s] = draft ? [own] : await localizeSectionRows([own], locale)
  return { config, title: s.title?.trim() || null, endLabel: s.cta_label?.trim() || null, endHref: safeHref(s.cta_url), blockId: own.id }
}

/** The sections a page shows: its layout for the surface, minus the types the plan doesn't include. */
export async function getPageSections(opts: PageModelOptions = {}): Promise<HomepageSection[]> {
  return (await shopperSections(opts)).sections
}

/** Loads the data of any of a page's sections; the page-wide part is read once and shared. */
export type SectionLoader = (sections: HomepageSection[]) => Promise<SectionData>

// A section slower than this is logged, so the one holding up a page shows in the pod logs.
const SLOW_SECTION_MS = 3000

/** A page's sections and a loader for their data, for a page that loads each section on its own (streamed). */
export async function homeSections(opts: PageModelOptions = {}): Promise<{ audience: HomepageAudience; sections: HomepageSection[]; load: SectionLoader }> {
  const { resolved, audience, sections } = await shopperSections(opts)
  const base = loadHomeBase({ ...resolved, audience })
  // Nothing may await it (no sections); a failure then still reaches each loader that does.
  base.catch(() => {})
  const load: SectionLoader = async picked => {
    const started = Date.now()
    try {
      return await loadSectionDataWith(picked, await base)
    } finally {
      const ms = Date.now() - started
      if (ms > SLOW_SECTION_MS) console.warn('[home] slow section', picked.map(s => s.type).join(','), ms)
    }
  }
  return { audience, sections, load }
}

/** Everything a page's sections render: the sections plus the data each one needs. */
export async function buildHomeModel(opts: PageModelOptions = {}): Promise<HomeModel> {
  const { audience, sections, load } = await homeSections(opts)
  return { audience, sections, data: await load(sections) }
}

/**
 * The About figures and story; the built-in ones (no stats or about copy saved) in the visitor's language, so the
 * app's JSON reads like the web. A store's own words arrive translated by the overlay.
 */
async function builtInAbout(storefront: { statsJson: string; aboutCopy: string }, storeName: string, flagshipCopy: boolean) {
  // Outside a request (scripts) the built-in copy stays English.
  const t = await getTranslations('storefront.home.about').catch(() => null)
  const own = resolveAboutStats(storefront.statsJson, false)
  const stats = own.length
    ? own
    : resolveAboutStats('', flagshipCopy).map(s => (t && ABOUT_STAT_KEYS[s.label] ? { ...s, label: t(ABOUT_STAT_KEYS[s.label]) } : s))
  const { isIndia } = await getStoreRegion()
  const aboutCopy = storefront.aboutCopy.trim() || (t ? t(isIndia ? 'story' : 'abroad.story', { storeName }) : defaultAboutCopy('', storeName, isIndia))
  return { stats, aboutCopy, isIndia }
}

/** The data the given sections need, and nothing else. */
export async function loadSectionData(
  sections: HomepageSection[],
  opts: Pick<PageModelOptions, 'surface' | 'page' | 'audience' | 'draft'> = {}
): Promise<SectionData> {
  return loadSectionDataWith(sections, await loadHomeBase(opts))
}

/** What a page's sections share, read once per page: flags, the store's own copy, the business links. */
export interface HomeBase {
  locale: Locale | null
  surface: HomepageSurface
  page: HomepagePage
  audience: HomepageAudience
  draft?: HomepageDraftState | null
  shared: Pick<SectionData, 'gstEnabled' | 'codEnabled' | 'flagshipCopy' | 'isIndia' | 'stats' | 'aboutCopy' | 'storeName' | 'businessLandingUrl' | 'businessSignupUrl'>
}

async function businessLinks() {
  const host = await getHost()
  const isLocal = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|$)/.test(host) || /\.local(:|$)/.test(host)
  // THIS tenant's business portal ({slug}.business.<root>), not the flagship's.
  const { businessHostForHost } = await import('@/lib/tenancy/forms-host')
  const businessOrigin = isLocal ? '' : `https://${businessHostForHost(host)}`
  return {
    businessLandingUrl: isLocal ? '/business' : `${businessOrigin}/`,
    businessSignupUrl: isLocal ? '/business/signup' : `${businessOrigin}/signup`,
  }
}

export async function loadHomeBase(opts: Pick<PageModelOptions, 'surface' | 'page' | 'audience' | 'draft'> = {}): Promise<HomeBase> {
  // Cached reads hold the source text; the visitor's language is laid over them here, once per request.
  const locale = await contentLocaleForRequest()
  const { surface = 'web', page = 'home', audience = 'store', draft } = await withSite(opts, locale)
  const { resolveTenantId } = await import('@/lib/tenancy/tenant-context')
  const [storefront, { gstEnabled, codEnabled }, tenantId, identity, links] = await Promise.all([
    getStorefrontContent().then(c => localizeStorefrontContent(c, locale)),
    getFeatureFlags(),
    // Platform hosts resolve to no tenant context: Jeffi Stores' own copy.
    resolveTenantId().catch(() => null),
    getStoreIdentity(),
    businessLinks(),
  ])
  // Flagship copy is withheld from tenants; an unset value means a tenant that hasn't written one.
  const flagshipCopy = !tenantId || tenantId === FLAGSHIP_TENANT_ID
  const { stats, aboutCopy, isIndia } = await builtInAbout(storefront, identity.name, flagshipCopy)
  return {
    locale,
    surface,
    page,
    audience,
    draft,
    shared: { gstEnabled, codEnabled, flagshipCopy, isIndia, stats, aboutCopy, storeName: identity.name, ...links },
  }
}

/** The given sections' own data over the page-wide part. */
export async function loadSectionDataWith(sections: HomepageSection[], base: HomeBase): Promise<SectionData> {
  const { locale, surface, page, audience, draft } = base
  const { gstEnabled } = base.shared
  const needs = planDataNeeds(sections, surface, page)
  const rowPlan = planProductRows(sections)

  // Honor the offer-slider section's picked offers (config.offerIds); fall back to all active.
  const offerSection = sections.find(s => s.type === 'offer_slider')
  const rawOfferIds = offerSection?.config?.offerIds
  const pickedOfferIds = Array.isArray(rawOfferIds)
    ? rawOfferIds.filter((id): id is string => typeof id === 'string')
    : []

  const extrasPromise = loadSectionExtras(sections, gstEnabled)
  const [mainCategories, heroSlides, offers, categoryShowcase, topBrands, dealOfTheDay, freeShippingThreshold] =
    await Promise.all([
      needs.mainCategories ? cachedStoreRead('home.categories', {}, SHELL, getMainCategories) : Promise.resolve([]),
      needs.heroSlides
        ? getHeroSlides(surface, audience, draft?.heroSlides).then(slides => (draft ? slides : (localizeHero(slides as Record<string, unknown>[], locale) as Promise<typeof slides>)))
        : Promise.resolve([]),
      needs.offerSlider
        ? pickedOfferIds.length > 0
          ? listOffersByIds(pickedOfferIds)
          : listActiveOffers()
        : Promise.resolve([]),
      needs.categoryShowcase ? cachedStoreRead('home.showcase', { gstEnabled }, SHELL, () => getCategoryShowcase(gstEnabled)) : Promise.resolve([]),
      needs.topBrands ? cachedStoreRead('home.brands', {}, SHELL, getTopBrands) : Promise.resolve([]),
      needs.dealOfTheDay ? getDealOfTheDay(gstEnabled) : Promise.resolve([]),
      needs.freeShippingThreshold ? getFreeShippingThreshold() : Promise.resolve(0),
    ])

  // One query per distinct row config, fanned back out to the sections that share it.
  const rowResults = await Promise.all(
    [...rowPlan.entries()].map(async ([key, plan]) => {
      const products = await cachedProductRow({ ...plan, gstEnabled }, () =>
        getProductsForSource(plan.source, plan.limit, plan.categorySlug, gstEnabled)
      )
      return [key, products] as const
    })
  )
  const localizedRows = await localizeGroups(rowResults.map(([key, products]) => ({ key, products })), locale, [], 'products', PRODUCT_CARD)
  // Category links (grid, showcase, fallback hero) go to the language's own slug; `slug` stays the store's for the app.
  const categoryLinks = locale
    ? await linkSlugs('category', [...mainCategories, ...categoryShowcase, ...heroSlides.map((h: any) => ({ id: h.category_id, slug: h.slug }))], locale)
    : new Map<string, string>()
  const rowsByKey = new Map(localizedRows.map(r => [r.key, r.products] as const))
  const [localMainCategories, localShowcase, localDeals, localOffers, localHero] = await Promise.all([
    localizeRows(mainCategories, locale, CATEGORY).then(rows => applyLinkSlugs(rows, categoryLinks)),
    localizeGroups(categoryShowcase, locale, CATEGORY, 'products', PRODUCT_CARD).then(rows => applyLinkSlugs(rows, categoryLinks)),
    localizeRows(dealOfTheDay, locale, PRODUCT_CARD),
    localizeRows(offers, locale, OFFER),
    Promise.resolve(applyLinkSlugs(heroSlides as Record<string, unknown>[], categoryLinks, 'category_id')),
  ])
  const extras = await extrasPromise
  const productRows = new Map<string, any[]>()
  for (const s of sections) {
    if (s.type !== 'product_row') continue
    productRows.set(s.id, rowsByKey.get(productRowKey(s, sectionLimit(s, 8))) ?? [])
  }

  return {
    ...base.shared,
    heroSlides: localHero,
    offers: localOffers,
    mainCategories: localMainCategories,
    topBrands,
    categoryShowcase: localShowcase,
    dealOfTheDay: localDeals,
    productRows,
    freeShippingThreshold,
    extras,
  }
}

/** A card plus the row badge the web derives from the raw row ("New", "Bundle", "Back in stock"). */
export type HomeCard = CardProps & { badge: string | null }

/** A section as the app reads it: copy defaults filled in, tiles validated (or the built-in ones). */
export type HomeSectionJson = HomepageSection & {
  page: HomepagePage
  layout: SectionLayout
  copy: SectionCopy
  items: Record<string, string>[] | null
  /** Where it sits between the products on a listing page; ignored on the homepage. */
  placement: SectionPlacement
  /** Width / height for the section's cards or banner, or null for its own look. */
  aspect: number | null
}

/**
 * GET /api/home body for the app. Maps become objects and every product list is reduced to card
 * props: the raw rows carry internal columns (cost_price, supplier_id, storage keys).
 */
export interface HomeModelJson {
  audience: HomepageAudience
  sections: HomeSectionJson[]
  data: Omit<SectionData, 'productRows' | 'extras' | 'dealOfTheDay' | 'categoryShowcase'> & {
    productRows: Record<string, HomeCard[]>
    dealOfTheDay: HomeCard[]
    categoryShowcase: { id: string; name: string; slug: string; products: HomeCard[] }[]
    extras: Record<string, unknown>
  }
}

const TILE_KEYS: Partial<Record<SectionType, string[]>> = {
  trust_strip: ['icon', 'label'],
  benefits: ['icon', 'title', 'sub'],
  why_us: ['icon', 'title', 'desc', 'color'],
  blog_teaser: ['title', 'excerpt', 'url', 'imageUrl'],
  social_strip: ['imageUrl', 'url', 'caption'],
}

// Same rule as SectionRenderer's tiles(): admin jsonb rows missing a key are dropped.
function validTiles(raw: unknown, keys: string[]): Record<string, string>[] | null {
  if (!Array.isArray(raw)) return null
  const rows = raw.filter(r => !!r && typeof r === 'object' && keys.every(k => typeof (r as any)[k] === 'string'))
  return rows.length > 0 ? (rows as Record<string, string>[]) : null
}

function sectionItems(s: HomepageSection, data: SectionData): Record<string, string>[] | null {
  const cfg = s.config ?? {}
  if (s.type === 'about') return validTiles(cfg.stats, ['value', 'label']) ?? data.stats
  const keys = TILE_KEYS[s.type]
  if (!keys) return null
  let rows = validTiles(cfg.items, keys)
  if (s.type === 'blog_teaser' || s.type === 'social_strip') {
    // `video` is optional, so it is checked here rather than in TILE_KEYS.
    rows = (rows ?? [])
      .map(i => ({
        ...i,
        url: safeHref(i.url) ?? '',
        imageUrl: safeHref(i.imageUrl) ?? '',
        ...(typeof i.video === 'string' ? { video: safeHref(i.video) ?? '' } : {}),
      }))
      .filter(i => i.url && (s.type === 'social_strip' ? i.imageUrl : (i as Record<string, string>).title?.trim()))
    return rows.length ? rows : null
  }
  const tiles = rows ?? tileDefaultsFor(s.type, data.flagshipCopy ?? true, data.isIndia ?? true)
  return s.type === 'trust_strip' && tiles
    ? honestTrustTiles(tiles as { icon: string; label: string }[], { freeShippingThreshold: data.freeShippingThreshold, codEnabled: data.codEnabled ?? true })
    : tiles
}

export function toHomeModelJson({ audience, sections, data }: HomeModel): HomeModelJson {
  const cards = (rows: any[], badgeFor?: (row: any) => string | null): HomeCard[] =>
    cardPropsFor(rows, data.gstEnabled).map((c, i) => ({ ...c, badge: badgeFor?.(rows[i]) ?? null }))
  const extras: Record<string, unknown> = {}
  const productRows: Record<string, HomeCard[]> = {}
  for (const s of sections) {
    if (s.type === 'product_row') {
      const days = justLandedDays(s)
      productRows[s.id] = cards(
        data.productRows.get(s.id) ?? [],
        days ? r => (launchedWithin(r, days) ? 'New' : null) : undefined
      )
    }
    if (!data.extras.has(s.id)) continue
    const value = data.extras.get(s.id)
    switch (s.type) {
      case 'countdown_deal': {
        const deal = value as CountdownDealData | null
        extras[s.id] = deal ? { ...deal, product: cards([deal.product])[0] } : null
        break
      }
      case 'category_tabs':
        extras[s.id] = (value as CategoryTab[]).map(t => ({ ...t, products: cards(t.products) }))
        break
      case 'bundle_spotlight':
        extras[s.id] = cards(value as any[], r => (r.is_bundle ? 'Bundle' : null))
        break
      case 'back_in_stock':
        extras[s.id] = cards(value as any[], () => 'Back in stock')
        break
      case 'product_spotlight': {
        const spot = value as SpotlightData | null
        const { headline, callouts } = spotlightConfig(s)
        extras[s.id] = spot ? { product: cards([spot.product])[0], headline, callouts } : null
        break
      }
      case 'composed' as SectionType: {
        // Data nodes by path: product rows become card props (raw rows carry internal columns).
        const data = (value ?? {}) as Record<string, unknown>
        const tree = (s.config as { tree?: { kind?: string } } | null)?.tree
        const productPaths = new Set<string>()
        const walk = (n: any, path: string) => {
          if (!n || typeof n !== 'object') return
          if (n.kind === 'products') productPaths.add(path)
          if (Array.isArray(n.children)) n.children.forEach((c: unknown, i: number) => walk(c, `${path}.${i}`))
        }
        walk(tree, '0')
        extras[s.id] = Object.fromEntries(Object.entries(data).map(([path, v]) => [path, productPaths.has(path) ? cards((v as any[]) ?? []) : v]))
        break
      }
      default:
        extras[s.id] = value
    }
  }
  // Config-only sections: the app reads the validated shape instead of raw admin JSON.
  for (const s of sections) {
    if (s.type === 'motion_hero') extras[s.id] = { slides: motionHeroSlides(s), intervalMs: motionHeroIntervalMs(s) }
    if (s.type === 'stories') extras[s.id] = { groups: storyGroups(s) }
    if (s.type === 'rewards_game') extras[s.id] = rewardsGamePublic(s)
    const business = businessSectionPublic(s)
    if (business) extras[s.id] = business
  }
  const sectionsJson: HomeSectionJson[] = sections.map(s => {
    const d = copyDefaultsFor(s.type, data.flagshipCopy ?? true, data.isIndia ?? true)
    const video = safeHref(typeof s.config?.video === 'string' ? s.config.video : null)
    return {
      ...s,
      page: rowPage(s),
      layout: sectionLayout(s),
      copy: {
        eyebrow: s.eyebrow ?? d.eyebrow,
        title: s.title ?? d.title,
        subtitle: (s.type === 'about' ? s.subtitle || data.aboutCopy : s.subtitle) ?? d.subtitle,
        body: (typeof s.config?.body === 'string' ? s.config.body : null) ?? d.body,
        imageUrl: (typeof s.config?.imageUrl === 'string' ? s.config.imageUrl : null) ?? d.imageUrl,
        ...(video ? { video } : {}),
        ctaLabel: s.cta_label ?? d.ctaLabel,
        ctaUrl: s.cta_url ?? d.ctaUrl,
      },
      items: sectionItems(s, data),
      placement: sectionPlacement(s),
      aspect: sectionAspect(s),
    }
  })
  return {
    audience,
    sections: sectionsJson,
    data: {
      ...data,
      productRows,
      dealOfTheDay: cards(data.dealOfTheDay),
      categoryShowcase: data.categoryShowcase.map((c: any) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        ...(c.link_slug ? { link_slug: c.link_slug } : {}),
        products: cards(c.products),
      })),
      extras,
    },
  }
}
