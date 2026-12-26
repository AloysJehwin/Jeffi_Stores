// The homepage's endless feed: showcase rows after the store's own sections, a few per scroll load. What it shows and
// how is the owner's (home-feed-config.ts). Stateless: the browser holds the cursor (rows drawn, products shown) and sends it back with each load.
import { queryMany } from '@/lib/shared/db'
import { cachedStoreRead, type StoreReadOptions } from '@/lib/cache/scope'
import { SHELL } from '@/lib/catalog/catalog-cache'
import { withCardStock } from '@/lib/catalog/live-stock'
import { getProductCards, getProductCardsByIds } from '@/lib/catalog/product-cards'
import { alsoViewedWith } from '@/lib/catalog/product-affinity'
import { FEED_MAX_CATEGORIES, FEED_MAX_ROWS, FEED_ROW_SIZE_RANGE, FEED_KINDS, homeFeedConfig, shapeOf, type FeedKind, type FeedMix, type FeedShape, type HomeFeedConfig } from '@/lib/catalog/home-feed-config'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { CATEGORY_LINK, PRODUCT_CARD, contentLocaleForRequest, localizeGroups, localizeRows } from '@/lib/i18n/content/overlay'
import { SHOWN_SAVING_SQL, shownOffSql, shownPriceSql } from '@/lib/queries/shared'

export type { FeedKind, FeedShape } from '@/lib/catalog/home-feed-config'

export const FEED_MIN_CARDS = 4
const POOL = 48
const MAX_SEEN = FEED_MAX_ROWS * FEED_ROW_SIZE_RANGE[1]
const MAX_RECENT = 7
// Rows whose pools are read per load: a long run of thin rows still ends the call.
const MAX_TRIES = 8
const MIN_TILES = 4
const KINDS = new Set<FeedKind>(FEED_KINDS)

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
  /** This visit's number, for a mix that differs on every visit. */
  seed: number | null
  /** Times the feed has started over. */
  round: number
}
export interface FeedPage {
  rows: FeedRow[]
  gstEnabled: boolean
  /** null: nothing fresh is left. */
  next: FeedCursor | null
  /** What the next load will most likely draw, for its skeletons. */
  shapes: FeedShape[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLOT_KEY = /^[a-z]+(:[0-9a-z-]{1,40})?$/

function strings(v: unknown, re: RegExp, max: number): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && re.test(x)))].slice(0, max)
}

/** The browser's cursor, cleaned: anything malformed reads as a fresh start of that field. */
export function readCursor(raw: unknown): FeedCursor {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? Math.min(v, max) : 0)
  return {
    step: count(o.step, FEED_MAX_ROWS),
    drawn: count(o.drawn, FEED_MAX_ROWS),
    seen: strings(o.seen, UUID, MAX_SEEN),
    used: strings(o.used, SLOT_KEY, 400),
    last: typeof o.last === 'string' && KINDS.has(o.last as FeedKind) ? (o.last as FeedKind) : null,
    recent: strings(o.recent, UUID, MAX_RECENT),
    seed: count(o.seed, 2 ** 31) || null,
    round: count(o.round, FEED_MAX_ROWS),
  }
}

/** Every slot the feed could draw: one of each kind in the owner's order, over and over until all are placed. */
export function planFeed(queues: Partial<Record<FeedKind, FeedSlot[]>>, kinds: readonly FeedKind[] = FEED_KINDS): FeedSlot[] {
  const lists = kinds.map(k => queues[k] ?? [])
  const out: FeedSlot[] = []
  for (let i = 0; lists.some(l => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i])
  return out
}

/** The next slot to try: the first not drawn yet of another kind than the row before, else the first not drawn yet. */
export function nextSlot(plan: FeedSlot[], used: ReadonlySet<string>, last: FeedKind | null): FeedSlot | undefined {
  return plan.find(s => !used.has(s.key) && s.kind !== last) ?? plan.find(s => !used.has(s.key))
}

const DAY_MS = 86_400_000
const IST_MS = 5.5 * 3_600_000
/** The number a mix is shuffled by: the day in India, or this visit's own. Null keeps the order. */
export function mixSeed(mix: FeedMix, visit: number, now = Date.now()): number | null {
  return mix === 'fixed' ? null : mix === 'daily' ? Math.floor((now + IST_MS) / DAY_MS) : visit
}

const hash = (text: string) => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** The list in an order `seed` decides: the same seed and salt always give the same one. */
export function mixed<T>(list: readonly T[], seed: number | null, salt: string): T[] {
  const out = [...list]
  if (seed === null) return out
  let a = hash(`${seed}:${salt}`)
  for (let i = out.length - 1; i > 0; i--) {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    const j = ((t ^ (t >>> 14)) >>> 0) % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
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

interface PoolQuery {
  where: string
  orderBy: string
  params?: unknown[]
  /** Ranked by orders, which don't void the catalog: read through, as the home rows' best sellers are. */
  live?: boolean
}

function poolQuery(slot: FeedSlot, gstEnabled: boolean): PoolQuery | null {
  switch (slot.kind) {
    case 'best':
      return { where: 'p.is_active = true', orderBy: 'total_sold DESC, p.created_at DESC', live: true }
    case 'new':
      return { where: 'p.is_active = true', orderBy: 'p.created_at DESC' }
    case 'deals':
      return { where: `p.is_active = true AND ${SHOWN_SAVING_SQL} > 0`, orderBy: `${shownOffSql(gstEnabled)} DESC, p.created_at DESC` }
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
      return slot.band ? { where: `p.is_active = true AND ${shownPriceSql(gstEnabled)} <= $1`, orderBy: 'p.is_featured DESC, p.created_at DESC', params: [slot.band] } : null
    default:
      return null
  }
}

async function pool(slot: FeedSlot, gstEnabled: boolean): Promise<any[]> {
  const q = poolQuery(slot, gstEnabled)
  if (!q) return []
  const load = () => getProductCards({ where: q.where, orderBy: q.orderBy, params: q.params, limit: POOL, gstEnabled })
  if (q.live) return load()
  const args = { kind: slot.kind, category: slot.category?.id ?? null, band: slot.band ?? null, gstEnabled }
  return withCardStock(await cachedStoreRead('home.feed.pool', args, POOLED, load))
}

/** Categories with enough products for a row, their subcategories' products counted in: the owner's picks in their
 *  order, else the fullest ones. */
async function feedCategories(ids: string[]): Promise<FeedCategory[]> {
  const rows = await cachedStoreRead('home.feed.categories', ids.length ? { ids } : {}, SHELL, () =>
    queryMany<FeedCategory>(
      `SELECT c.id, c.name, c.slug, c.image_url, c.icon_name, COUNT(p.id)::int AS product_count
         FROM categories c
         JOIN products p ON p.is_active = true
          AND p.category_id IN (SELECT ch.id FROM categories ch WHERE ch.id = c.id OR ch.parent_category_id = c.id)
        WHERE c.is_active = true${ids.length ? ' AND c.id = ANY($3::uuid[])' : ''}
        GROUP BY c.id, c.name, c.slug, c.image_url, c.icon_name, c.display_order
       HAVING COUNT(p.id) >= $1
        ORDER BY COUNT(p.id) DESC, c.display_order ASC
        LIMIT $2`,
      [FEED_MIN_CARDS, FEED_MAX_CATEGORIES, ...(ids.length ? [ids] : [])]
    )
  )
  return ids.length ? [...rows].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : rows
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
async function feedBands(bands: number[], gstEnabled: boolean): Promise<number[]> {
  const rows = await cachedStoreRead('home.feed.bands', { bands, gstEnabled }, SHELL, () =>
    queryMany<{ band: number; n: number; total: number }>(
      `WITH priced AS MATERIALIZED (SELECT ${shownPriceSql(gstEnabled)} AS price FROM products p WHERE p.is_active = true)
       SELECT b.band::int AS band,
              COUNT(*) FILTER (WHERE priced.price <= b.band)::int AS n,
              COUNT(*)::int AS total
         FROM unnest($1::int[]) AS b(band)
         CROSS JOIN priced
        GROUP BY b.band
        ORDER BY b.band`,
      [bands]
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

/** The feed's slots for this store and shopper. With both kinds on, categories alternate "newest" and "most bought". */
export function feedSlots({ categories, brands, bands, recent }: Sources, kinds: readonly FeedKind[] = FEED_KINDS): FeedSlot[] {
  const seeds = recent.filter(p => p.category_id).slice(0, 2)
  const split = kinds.includes('category') && kinds.includes('picks')
  return planFeed({
    best: [{ key: 'best', kind: 'best' }],
    new: [{ key: 'new', kind: 'new' }],
    deals: [{ key: 'deals', kind: 'deals' }],
    rated: [{ key: 'rated', kind: 'rated' }],
    recent: recent.length >= FEED_MIN_CARDS ? [{ key: 'recent', kind: 'recent' }] : [],
    because: seeds.map(p => ({ key: `because:${p.id}`, kind: 'because' as const, seed: { id: p.id, name: p.name, slug: p.slug } })),
    category: categories.filter((_, i) => !split || i % 2 === 0).map(c => ({ key: `category:${c.id}`, kind: 'category' as const, category: c })),
    picks: categories.filter((_, i) => !split || i % 2 === 1).map(c => ({ key: `picks:${c.id}`, kind: 'picks' as const, category: c })),
    price: bands.map(b => ({ key: `price:${b}`, kind: 'price' as const, band: b })),
    tiles: categories.length >= MIN_TILES ? [{ key: 'tiles', kind: 'tiles' }] : [],
    brands: brands.length >= MIN_TILES ? [{ key: 'brands', kind: 'brands' }] : [],
  }, kinds)
}

/** One load of the feed: rows of different kinds in turn, no product twice until it starts over. Whether the feed is
 *  on is the caller's to check (homeFeedSettings). */
export async function loadFeedPage(rawCursor: unknown, config: HomeFeedConfig = homeFeedConfig(null)): Promise<FeedPage> {
  const cursor = readCursor(rawCursor)
  const { gstEnabled } = await getFeatureFlags()
  const want = Math.min(config.rowsPerLoad, config.maxRows - cursor.drawn)
  if (!config.kinds.length || want <= 0 || cursor.step >= FEED_MAX_ROWS) return { rows: [], gstEnabled, next: null, shapes: [] }
  const visit = cursor.seed ?? 1 + Math.floor(Math.random() * (2 ** 31 - 1))
  const productSeed = mixSeed(config.productOrder, visit)
  const buyable = (p: any) => config.soldOut || inStock(p)

  const locale = await contentLocaleForRequest()
  const [rawCategories, brands, bands, rawRecent] = await Promise.all([
    feedCategories(config.categoryIds),
    feedBrands(),
    feedBands(config.bands, gstEnabled),
    cursor.recent.length ? getProductCardsByIds(cursor.recent, gstEnabled).then(withCardStock) : Promise.resolve([]),
  ])
  const [categories, recent] = await Promise.all([
    localizeRows(rawCategories, locale, CATEGORY_LINK),
    localizeRows(rawRecent.filter(buyable), locale, PRODUCT_CARD),
  ])
  const slots = feedSlots({ categories, brands, bands, recent }, config.kinds)
  const planFor = (round: number) => mixed(slots, mixSeed(config.rowOrder, visit), `rows:${round}`)
  let round = cursor.round
  let plan = planFor(round)
  let used = new Set(cursor.used)
  let seen = new Set(cursor.seen)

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
  for (const s of plan.filter(s => !used.has(s.key) && shapeOf(s.kind) === 'products').slice(0, want + 2)) void poolFor(s)

  const rows: FeedRow[] = []
  let last = cursor.last
  let tries = 0
  let restarted = false
  // Starting over: everything may come again, once per load so an empty store still ends.
  const startOver = () => {
    if (!config.repeat || restarted || !(cursor.drawn + rows.length)) return false
    restarted = true
    round++
    plan = planFor(round)
    used = new Set()
    seen = new Set()
    return true
  }
  while (rows.length < want && (tries < MAX_TRIES || (!rows.length && tries < MAX_TRIES * 3))) {
    const slot = nextSlot(plan, used, last)
    if (!slot) {
      if (startOver()) continue
      break
    }
    tries++
    used.add(slot.key)
    const shape = shapeOf(slot.kind)
    if (shape === 'tiles') {
      rows.push({ ...slot, shape, categories: categories.slice(0, 16) })
    } else if (shape === 'brands') {
      rows.push({ ...slot, shape, brands })
    } else {
      const pooled = await poolFor(slot)
      const candidates = slot.kind === 'recent' ? pooled : mixed(pooled, productSeed, `${round}:${slot.key}`)
      const fresh = candidates.filter(p => !seen.has(p.id) && buyable(p) && (slot.kind === 'recent' || !recentIds.has(p.id))).slice(0, config.rowSize)
      if (fresh.length < FEED_MIN_CARDS) continue
      for (const p of fresh) seen.add(p.id)
      rows.push({ ...slot, shape, products: fresh })
    }
    last = slot.kind
  }

  // Product rows in the shopper's language; the recently viewed one already is.
  const productRows = rows.filter((r): r is Extract<FeedRow, { shape: 'products' }> => r.shape === 'products' && r.kind !== 'recent')
  const localized = await localizeGroups(productRows, locale, [], 'products', PRODUCT_CARD)
  // By row, not by key: a feed that starts over can hold the same slot twice.
  const translated = new Map<FeedRow, FeedRow>(productRows.map((r, i) => [r, localized[i] ?? r]))
  const out = rows.map(r => translated.get(r) ?? r)

  const step = cursor.step + 1
  const drawn = cursor.drawn + out.length
  const room = Math.min(config.rowsPerLoad, config.maxRows - drawn)
  const left = !!nextSlot(plan, used, last)
  const more = room > 0 && step < FEED_MAX_ROWS && (left || (config.repeat && out.length > 0))
  return {
    rows: out,
    gstEnabled,
    next: more ? { step, drawn, seen: [...seen], used: [...used], last, recent: cursor.recent, seed: visit, round } : null,
    shapes: more ? peekShapes(left ? plan : planFor(round + 1), left ? used : new Set(), last, room) : [],
  }
}
