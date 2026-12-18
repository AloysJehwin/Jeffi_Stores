// The homepage's endless feed: showcase rows after the store's own sections, a few per scroll load.
// Stateless: the browser holds the cursor (rows drawn, products shown) and sends it back with each load.
import { queryMany } from '@/lib/shared/db'
import { cachedStoreRead, type StoreReadOptions } from '@/lib/cache/scope'
import { SHELL } from '@/lib/catalog/catalog-cache'
import { withCardStock } from '@/lib/catalog/live-stock'
import { getProductCards, getProductCardsByIds } from '@/lib/catalog/product-cards'
import { alsoViewedWith } from '@/lib/catalog/product-affinity'
import { getFeatureFlags, getStorefrontContent } from '@/lib/catalog/site-controls'
import { CATEGORY_LINK, PRODUCT_CARD, contentLocaleForRequest, localizeGroups, localizeRows } from '@/lib/i18n/content/overlay'
import { VARIANT_MIN_PRICE_INCL_GST_SQL } from '@/lib/queries'

export const FEED_ROW_SIZE = 12
export const FEED_MIN_CARDS = 4
export const FEED_ROWS_PER_LOAD = 3
/** The most loads one visit gets, whatever the catalog holds. */
export const FEED_MAX_LOADS = 40
const POOL = 48
const MAX_SEEN = FEED_MAX_LOADS * FEED_ROWS_PER_LOAD * FEED_ROW_SIZE
const MAX_RECENT = 7
// Rows whose pools are read per load: a long run of thin rows still ends the call.
const MAX_TRIES = 8
const MAX_CATEGORIES = 24
const MIN_TILES = 4
const PRICE_BANDS = [299, 499, 999, 1999, 4999]

export type FeedKind = 'best' | 'new' | 'deals' | 'rated' | 'recent' | 'because' | 'category' | 'picks' | 'price' | 'tiles' | 'brands'
export type FeedShape = 'products' | 'tiles' | 'brands'
const KINDS = new Set<FeedKind>(['best', 'new', 'deals', 'rated', 'recent', 'because', 'category', 'picks', 'price', 'tiles', 'brands'])

export interface FeedCategory {
  id: string
  name: string
  slug: string
  image_url: string | null
  icon_name: string | null
  product_count: number
}
export interface FeedBrand {
  id: string
  name: string
  slug: string
  logo_url: string | null
  product_count: number
}
export interface FeedSlot {
  key: string
  kind: FeedKind
  category?: FeedCategory
  band?: number
  seed?: { id: string; name: string; slug: string }
}
export type FeedRow =
  | (FeedSlot & { shape: 'products'; products: any[] })
  | (FeedSlot & { shape: 'tiles'; categories: FeedCategory[] })
  | (FeedSlot & { shape: 'brands'; brands: FeedBrand[] })

export interface FeedCursor {
  step: number
  /** Rows drawn so far: the next row's place, which sets its background. */
  drawn: number
  /** Products the feed has shown: never twice. */
  seen: string[]
  /** Slot keys drawn (or found too thin). */
  used: string[]
  last: FeedKind | null
  /** The shopper's recently viewed products (their browser's list), newest first. */
  recent: string[]
}
export interface FeedPage {
  rows: FeedRow[]
  gstEnabled: boolean
  /** null: nothing fresh is left. */
  next: FeedCursor | null
  /** What the next load will most likely draw, for its skeletons. */
  shapes: FeedShape[]
}

export const shapeOf = (kind: FeedKind): FeedShape => (kind === 'tiles' ? 'tiles' : kind === 'brands' ? 'brands' : 'products')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLOT_KEY = /^[a-z]+(:[0-9a-z-]{1,40})?$/

function strings(v: unknown, re: RegExp, max: number): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && re.test(x)))].slice(0, max)
}

/** The browser's cursor, cleaned: anything malformed reads as a fresh start of that field. */
export function readCursor(raw: unknown): FeedCursor {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const step = typeof o.step === 'number' && Number.isInteger(o.step) && o.step > 0 ? Math.min(o.step, FEED_MAX_LOADS) : 0
  const drawn = typeof o.drawn === 'number' && Number.isInteger(o.drawn) && o.drawn > 0 ? Math.min(o.drawn, FEED_MAX_LOADS * FEED_ROWS_PER_LOAD) : 0
  return {
    step,
    drawn,
    seen: strings(o.seen, UUID, MAX_SEEN),
    used: strings(o.used, SLOT_KEY, 400),
    last: typeof o.last === 'string' && KINDS.has(o.last as FeedKind) ? (o.last as FeedKind) : null,
    recent: strings(o.recent, UUID, MAX_RECENT),
  }
}

// The order kinds come in; after it, the category and price rows alternate until they run out.
const PATTERN: FeedKind[] = ['best', 'category', 'recent', 'deals', 'tiles', 'new', 'picks', 'because', 'price', 'brands', 'rated', 'category', 'price', 'because', 'picks']
const TAIL: FeedKind[] = ['category', 'price', 'picks']

/** Every slot the feed could draw, in order. */
export function planFeed(queues: Partial<Record<FeedKind, FeedSlot[]>>): FeedSlot[] {
  const q = new Map(Object.entries(queues).map(([k, v]) => [k, [...(v ?? [])]]))
  const out: FeedSlot[] = []
  const take = (k: FeedKind) => {
    const s = q.get(k)?.shift()
    if (s) out.push(s)
  }
  for (const k of PATTERN) take(k)
  while (TAIL.some(k => q.get(k)?.length)) for (const k of TAIL) take(k)
  for (const rest of q.values()) out.push(...rest)
  return out
}

/** The next slot to try: the first not drawn yet whose kind differs from the row before. */
export function nextSlot(plan: FeedSlot[], used: ReadonlySet<string>, last: FeedKind | null): FeedSlot | undefined {
  return plan.find(s => !used.has(s.key) && s.kind !== last)
}

/** The shapes of the next `n` rows, if every slot fills. */
export function peekShapes(plan: FeedSlot[], used: ReadonlySet<string>, last: FeedKind | null, n: number): FeedShape[] {
  const taken = new Set(used)
  const out: FeedShape[] = []
  let prev = last
  while (out.length < n) {
    const s = nextSlot(plan, taken, prev)
    if (!s) break
    taken.add(s.key)
    out.push(shapeOf(s.kind))
    prev = s.kind
  }
  return out
}

/** A card the shopper can buy now. */
export function inStock(row: { has_variants?: boolean; variant_stock_total?: unknown; stock_status?: string | null }): boolean {
  return row.has_variants ? Number(row.variant_stock_total ?? 0) > 0 : row.stock_status !== 'Out of Stock'
}

const POOLED: StoreReadOptions = { ttl: 60, swr: 60, domains: ['catalog'], keep: rows => rows.length > 0 }
const IN_CATEGORY = 'p.category_id IN (SELECT ch.id FROM categories ch WHERE ch.id = $1::uuid OR ch.parent_category_id = $1::uuid)'
const PRICE_SQL = `(CASE WHEN p.has_variants THEN COALESCE(${VARIANT_MIN_PRICE_INCL_GST_SQL}, p.base_price) ELSE p.base_price END)`

interface PoolQuery {
  where: string
  orderBy: string
  params?: unknown[]
  /** Ranked by orders, which don't void the catalog: read through, as the home rows' best sellers are. */
  live?: boolean
}

function poolQuery(slot: FeedSlot): PoolQuery | null {
  switch (slot.kind) {
    case 'best':
      return { where: 'p.is_active = true', orderBy: 'total_sold DESC, p.created_at DESC', live: true }
    case 'new':
      return { where: 'p.is_active = true', orderBy: 'p.created_at DESC' }
    case 'deals':
      return { where: 'p.is_active = true AND p.mrp > p.base_price', orderBy: '(p.mrp - p.base_price) / p.mrp DESC, p.created_at DESC' }
    case 'rated':
      return {
        where: `p.is_active = true AND p.id IN (SELECT r.product_id FROM product_reviews r WHERE r.is_approved = true GROUP BY r.product_id HAVING AVG(r.rating) >= 4)`,
        orderBy: '(SELECT AVG(r.rating) FROM product_reviews r WHERE r.product_id = p.id AND r.is_approved = true) DESC, p.created_at DESC',
      }
    case 'category':
      return slot.category ? { where: `p.is_active = true AND ${IN_CATEGORY}`, orderBy: 'p.is_featured DESC, p.created_at DESC', params: [slot.category.id] } : null
    case 'picks':
      return slot.category ? { where: `p.is_active = true AND ${IN_CATEGORY}`, orderBy: 'total_sold DESC, p.created_at DESC', params: [slot.category.id], live: true } : null
    case 'price':
      return slot.band ? { where: `p.is_active = true AND ${PRICE_SQL} <= $1`, orderBy: 'p.is_featured DESC, p.created_at DESC', params: [slot.band] } : null
    default:
      return null
  }
}

async function pool(slot: FeedSlot, gstEnabled: boolean): Promise<any[]> {
  const q = poolQuery(slot)
  if (!q) return []
  const load = () => getProductCards({ where: q.where, orderBy: q.orderBy, params: q.params, limit: POOL, gstEnabled })
  if (q.live) return load()
  const args = { kind: slot.kind, category: slot.category?.id ?? null, band: slot.band ?? null, gstEnabled }
  return withCardStock(await cachedStoreRead('home.feed.pool', args, POOLED, load))
}

/** Categories with enough products for a row, their subcategories' products counted in. */
async function feedCategories(): Promise<FeedCategory[]> {
  return cachedStoreRead('home.feed.categories', {}, SHELL, () =>
    queryMany<FeedCategory>(
      `SELECT c.id, c.name, c.slug, c.image_url, c.icon_name, COUNT(p.id)::int AS product_count
         FROM categories c
         JOIN products p ON p.is_active = true
          AND p.category_id IN (SELECT ch.id FROM categories ch WHERE ch.id = c.id OR ch.parent_category_id = c.id)
        WHERE c.is_active = true
        GROUP BY c.id, c.name, c.slug, c.image_url, c.icon_name, c.display_order
       HAVING COUNT(p.id) >= $1
        ORDER BY COUNT(p.id) DESC, c.display_order ASC
        LIMIT $2`,
      [FEED_MIN_CARDS, MAX_CATEGORIES]
    )
  )
}

async function feedBrands(): Promise<FeedBrand[]> {
  return cachedStoreRead('home.feed.brands', {}, SHELL, () =>
    queryMany<FeedBrand>(
      `SELECT b.id, b.name, b.slug, b.logo_url, COUNT(p.id)::int AS product_count
         FROM brands b
         JOIN products p ON p.brand_id = b.id AND p.is_active = true
        WHERE b.is_active = true
        GROUP BY b.id, b.name, b.slug, b.logo_url
       HAVING COUNT(p.id) >= 2
        ORDER BY COUNT(p.id) DESC, b.name ASC
        LIMIT 16`
    )
  )
}

/** Price bands that pick out part of the catalog: some products under them, not all. */
async function feedBands(): Promise<number[]> {
  const rows = await cachedStoreRead('home.feed.bands', {}, SHELL, () =>
    queryMany<{ band: number; n: number; total: number }>(
      `SELECT b.band::int AS band,
              COUNT(p.id) FILTER (WHERE ${PRICE_SQL} <= b.band)::int AS n,
              COUNT(p.id)::int AS total
         FROM unnest($1::int[]) AS b(band)
         CROSS JOIN products p
        WHERE p.is_active = true
        GROUP BY b.band
        ORDER BY b.band`,
      [PRICE_BANDS]
    )
  )
  return rows.filter(r => r.n >= FEED_MIN_CARDS && r.n < r.total).map(r => Number(r.band))
}

const ALSO_VIEWED: StoreReadOptions = { ttl: 300, swr: 300, domains: ['catalog'] }

/** Products like the one viewed: what its viewers also looked at, then the rest of its category. */
async function becausePool(seed: { id: string; categoryId: string | null }, gstEnabled: boolean): Promise<any[]> {
  const [ids, same] = await Promise.all([
    cachedStoreRead('home.feed.alsoViewed', { id: seed.id }, ALSO_VIEWED, () => alsoViewedWith(seed.id, 24)).catch(() => [] as string[]),
    seed.categoryId ? pool({ key: '', kind: 'category', category: { id: seed.categoryId } as FeedCategory }, gstEnabled) : Promise.resolve([]),
  ])
  const viewed = ids.length ? await getProductCardsByIds(ids, gstEnabled) : []
  return [...viewed, ...same].filter(p => p.id !== seed.id)
}

export interface RecentlyViewedPick {
  /** recent: the shopper's own list; because: products like one they viewed, when their list is too short. */
  kind: 'recent' | 'because'
  /** The product a "because" pick is like. */
  seed: { id: string; name: string; slug: string } | null
  products: any[]
  gstEnabled: boolean
}

/**
 * The feed's recently viewed sources for a band on another page: the browser's list (`ids`, newest first) still for
 * sale; with under `min` of those, what viewers of `seedId` (the page's product) or of the newest viewed one also looked
 * at. Null when neither has `min` products.
 */
export async function recentlyViewedProducts(ids: unknown, o: { limit: number; min?: number; exclude?: string | null; seedId?: string | null }): Promise<RecentlyViewedPick | null> {
  const recentIds = readCursor({ recent: ids }).recent
  const seedId = typeof o.seedId === 'string' && UUID.test(o.seedId) ? o.seedId : null
  const min = Math.max(1, o.min ?? 2)
  const [{ gstEnabled }, locale] = await Promise.all([getFeatureFlags(), contentLocaleForRequest()])
  const wanted = [...new Set([...recentIds, ...(seedId ? [seedId] : [])])]
  const rows = wanted.length ? await getProductCardsByIds(wanted, gstEnabled).then(withCardStock) : []
  const order = new Map(recentIds.map((id, i) => [id, i]))
  const recent = rows
    .filter(p => order.has(p.id) && p.id !== o.exclude && inStock(p))
    .sort((a, b) => order.get(a.id)! - order.get(b.id)!)
  if (recent.length >= min) return { kind: 'recent', seed: null, products: await localizeRows(recent.slice(0, o.limit), locale, PRODUCT_CARD), gstEnabled }

  const seed = rows.find(p => p.id === seedId) ?? rows.find(p => p.id === recentIds[0])
  if (!seed) return null
  const skip = new Set([seed.id, o.exclude])
  const like = (await becausePool({ id: seed.id, categoryId: seed.category_id ?? null }, gstEnabled).then(r => withCardStock(r)))
    .filter(p => !skip.has(p.id) && inStock(p))
    .filter((p, i, all) => all.findIndex(q => q.id === p.id) === i)
    .slice(0, o.limit)
  if (like.length < min) return null
  const [named] = await localizeRows([seed], locale, PRODUCT_CARD)
  return { kind: 'because', seed: { id: seed.id, name: named?.name ?? seed.name, slug: named?.slug ?? seed.slug }, products: await localizeRows(like, locale, PRODUCT_CARD), gstEnabled }
}

interface Sources {
  categories: FeedCategory[]
  brands: FeedBrand[]
  bands: number[]
  recent: any[]
}

/** The feed's slots for this store and shopper. Categories alternate between "newest" and "most bought" rows. */
export function feedSlots({ categories, brands, bands, recent }: Sources): FeedSlot[] {
  const seeds = recent.filter(p => p.category_id).slice(0, 2)
  return planFeed({
    best: [{ key: 'best', kind: 'best' }],
    new: [{ key: 'new', kind: 'new' }],
    deals: [{ key: 'deals', kind: 'deals' }],
    rated: [{ key: 'rated', kind: 'rated' }],
    recent: recent.length >= FEED_MIN_CARDS ? [{ key: 'recent', kind: 'recent' }] : [],
    because: seeds.map(p => ({ key: `because:${p.id}`, kind: 'because' as const, seed: { id: p.id, name: p.name, slug: p.slug } })),
    category: categories.filter((_, i) => i % 2 === 0).map(c => ({ key: `category:${c.id}`, kind: 'category' as const, category: c })),
    picks: categories.filter((_, i) => i % 2 === 1).map(c => ({ key: `picks:${c.id}`, kind: 'picks' as const, category: c })),
    price: bands.map(b => ({ key: `price:${b}`, kind: 'price' as const, band: b })),
    tiles: categories.length >= MIN_TILES ? [{ key: 'tiles', kind: 'tiles' }] : [],
    brands: brands.length >= MIN_TILES ? [{ key: 'brands', kind: 'brands' }] : [],
  })
}

/** One load of the feed: up to FEED_ROWS_PER_LOAD rows, none of the same kind back to back, no product twice. */
export async function loadFeedPage(rawCursor: unknown): Promise<FeedPage> {
  const cursor = readCursor(rawCursor)
  const [{ gstEnabled }, content] = await Promise.all([getFeatureFlags(), getStorefrontContent()])
  if (!content.homeFeedEnabled || cursor.step >= FEED_MAX_LOADS) return { rows: [], gstEnabled, next: null, shapes: [] }

  const locale = await contentLocaleForRequest()
  const [rawCategories, brands, bands, rawRecent] = await Promise.all([
    feedCategories(),
    feedBrands(),
    feedBands(),
    cursor.recent.length ? getProductCardsByIds(cursor.recent, gstEnabled).then(withCardStock) : Promise.resolve([]),
  ])
  const [categories, recent] = await Promise.all([
    localizeRows(rawCategories, locale, CATEGORY_LINK),
    localizeRows(rawRecent.filter(inStock), locale, PRODUCT_CARD),
  ])
  const plan = feedSlots({ categories, brands, bands, recent })
  const used = new Set(cursor.used)
  const seen = new Set(cursor.seen)

  // With a recently viewed row coming, the other rows leave those products to it.
  const recentIds = new Set(plan.some(s => s.kind === 'recent') ? recent.map(p => p.id) : [])
  const pools = new Map<string, Promise<any[]>>()
  const poolFor = (s: FeedSlot): Promise<any[]> => {
    let p = pools.get(s.key)
    if (!p) {
      const seedCategory = s.seed ? (recent.find(r => r.id === s.seed!.id)?.category_id ?? null) : null
      p = (
        s.kind === 'recent'
          ? Promise.resolve(recent)
          : s.kind === 'because' && s.seed
            ? becausePool({ id: s.seed.id, categoryId: seedCategory }, gstEnabled).then(r => withCardStock(r))
            : pool(s, gstEnabled)
      ).catch(err => {
        console.error('[home-feed] pool failed', s.kind, err)
        return []
      })
      pools.set(s.key, p)
    }
    return p
  }
  // The pools the next slots may need, read together; which rows fill is decided in order below.
  for (const s of plan.filter(s => !used.has(s.key) && shapeOf(s.kind) === 'products').slice(0, FEED_ROWS_PER_LOAD + 2)) void poolFor(s)

  const rows: FeedRow[] = []
  let last = cursor.last
  let tries = 0
  while (rows.length < FEED_ROWS_PER_LOAD && tries < MAX_TRIES) {
    const slot = nextSlot(plan, used, last)
    if (!slot) break
    tries++
    used.add(slot.key)
    const shape = shapeOf(slot.kind)
    if (shape === 'tiles') {
      rows.push({ ...slot, shape, categories: categories.slice(0, 16) })
    } else if (shape === 'brands') {
      rows.push({ ...slot, shape, brands })
    } else {
      const candidates = await poolFor(slot)
      const fresh = candidates.filter(p => !seen.has(p.id) && inStock(p) && (slot.kind === 'recent' || !recentIds.has(p.id))).slice(0, FEED_ROW_SIZE)
      if (fresh.length < FEED_MIN_CARDS) continue
      for (const p of fresh) seen.add(p.id)
      rows.push({ ...slot, shape, products: fresh })
    }
    last = slot.kind
  }

  // Product rows in the shopper's language; the recently viewed one already is.
  const productRows = rows.filter((r): r is Extract<FeedRow, { shape: 'products' }> => r.shape === 'products' && r.kind !== 'recent')
  const localized = await localizeGroups(productRows, locale, [], 'products', PRODUCT_CARD)
  const byKey = new Map(localized.map(r => [r.key, r]))
  const out = rows.map(r => byKey.get(r.key) ?? r)

  const step = cursor.step + 1
  const more = step < FEED_MAX_LOADS && !!nextSlot(plan, used, last)
  return {
    rows: out,
    gstEnabled,
    next: more ? { step, drawn: cursor.drawn + out.length, seen: [...seen], used: [...used], last, recent: cursor.recent } : null,
    shapes: more ? peekShapes(plan, used, last, FEED_ROWS_PER_LOAD) : [],
  }
}
