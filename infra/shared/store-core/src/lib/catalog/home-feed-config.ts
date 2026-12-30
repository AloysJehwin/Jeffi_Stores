// The endless homepage feed's settings, as the `home_feed` section stores them. Client-safe: the editor, the Site
// Builder and the server loader read the same normaliser.
import { configIds, configNumber, type HomepageSection, type SectionType } from './homepage-sections'

export const HOME_FEED: SectionType = 'home_feed'
/** One id for the block on every page document, so a publish merges it instead of adding a second. */
export const HOME_FEED_BLOCK_ID = 'home_feed'

export type FeedKind = 'best' | 'new' | 'deals' | 'rated' | 'recent' | 'because' | 'category' | 'picks' | 'price' | 'tiles' | 'brands'
export type FeedShape = 'products' | 'tiles' | 'brands'
/** fixed: as ranked or listed; daily: a new mix every day; visit: a new mix on every visit. */
export type FeedMix = 'fixed' | 'daily' | 'visit'
/** auto: never stops on its own; mixed: stops after `autoLoads` and asks; button: asks after the first load. */
export type FeedLoading = 'auto' | 'mixed' | 'button'

/** Every kind of row, in the built-in order. */
export const FEED_KINDS: FeedKind[] = ['best', 'category', 'recent', 'deals', 'tiles', 'new', 'picks', 'because', 'price', 'brands', 'rated']
export const FEED_MIXES: FeedMix[] = ['fixed', 'daily', 'visit']
export const FEED_LOADINGS: FeedLoading[] = ['mixed', 'auto', 'button']

export const FEED_ROW_SIZE = 12
export const FEED_ROW_SIZE_RANGE = [4, 20] as const
export const FEED_ROWS_PER_LOAD = 3
export const FEED_ROWS_PER_LOAD_MAX = 6
export const FEED_AUTO_LOADS = 8
export const FEED_AUTO_LOADS_MAX = 40
/** The most rows one visit gets, whatever the catalog holds. */
export const FEED_MAX_ROWS = 120
export const FEED_BANDS = [299, 499, 999, 1999, 4999]
export const FEED_MAX_BANDS = 8
export const FEED_MAX_CATEGORIES = 24
const BAND_LIMIT = 10_000_000

export interface HomeFeedConfig {
  /** The kinds shown, in order. Empty: nothing to show, the feed is off. */
  kinds: FeedKind[]
  rowOrder: FeedMix
  productOrder: FeedMix
  /** Categories the category rows and tiles use, in order; empty means all. */
  categoryIds: string[]
  /** "Under ₹…" rows, lowest first. */
  bands: number[]
  rowSize: number
  rowsPerLoad: number
  loading: FeedLoading
  autoLoads: number
  maxRows: number
  /** Start over when everything has been shown. */
  repeat: boolean
  soldOut: boolean
  browseAll: boolean
  backToTop: boolean
}

type Configured = Pick<HomepageSection, 'config'>
const NONE: Configured = { config: {} }

const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T => (all.includes(v as T) ? (v as T) : fallback)
const kindsIn = (v: unknown): FeedKind[] => (Array.isArray(v) ? [...new Set(v.filter((k): k is FeedKind => FEED_KINDS.includes(k as FeedKind)))] : [])

/** Every kind in the owner's order (new kinds last) and whether it shows. */
export function feedKindRows(section: Configured | null): { kind: FeedKind; on: boolean }[] {
  const { config } = section ?? NONE
  const order = kindsIn(config?.order)
  const off = new Set(kindsIn(config?.off))
  return [...order, ...FEED_KINDS.filter(k => !order.includes(k))].map(kind => ({ kind, on: !off.has(kind) }))
}

/** Amounts from a list or a typed line ("299, 499"): whole rupees, once each, lowest first. */
export function feedBands(raw: unknown): number[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(/[\s,;]+/)
  const clean = list.map(v => Math.floor(Number(String(v).replace(/[^\d.]/g, '')))).filter(n => Number.isFinite(n) && n > 0 && n <= BAND_LIMIT)
  return [...new Set(clean)].sort((a, b) => a - b).slice(0, FEED_MAX_BANDS)
}

export function homeFeedConfig(section: Configured | null): HomeFeedConfig {
  const s = section ?? NONE
  const c = s.config ?? {}
  const bands = feedBands(c.bands)
  return {
    kinds: feedKindRows(s).filter(r => r.on).map(r => r.kind),
    rowOrder: oneOf(c.rowOrder, FEED_MIXES, 'fixed'),
    productOrder: oneOf(c.productOrder, FEED_MIXES, 'fixed'),
    categoryIds: [...new Set(configIds(s, 'categoryIds'))].slice(0, FEED_MAX_CATEGORIES),
    bands: bands.length ? bands : FEED_BANDS,
    rowSize: Math.max(FEED_ROW_SIZE_RANGE[0], configNumber(s, 'rowSize', FEED_ROW_SIZE, FEED_ROW_SIZE_RANGE[1])),
    rowsPerLoad: configNumber(s, 'rowsPerLoad', FEED_ROWS_PER_LOAD, FEED_ROWS_PER_LOAD_MAX),
    loading: oneOf(c.loading, FEED_LOADINGS, 'mixed'),
    autoLoads: configNumber(s, 'autoLoads', FEED_AUTO_LOADS, FEED_AUTO_LOADS_MAX),
    maxRows: configNumber(s, 'maxRows', FEED_MAX_ROWS, FEED_MAX_ROWS),
    repeat: c.repeat === true,
    soldOut: c.soldOut === true,
    browseAll: c.browseAll !== false,
    backToTop: c.backToTop !== false,
  }
}

export const shapeOf = (kind: FeedKind): FeedShape => (kind === 'tiles' ? 'tiles' : kind === 'brands' ? 'brands' : 'products')

/** Loads that start on scroll before the button; null means all of them. */
export const feedAutoLoads = (c: HomeFeedConfig): number | null => (c.loading === 'auto' ? null : c.loading === 'button' ? 1 : c.autoLoads)

/** The first load's likely rows, for the skeletons the page is drawn with. Personal rows may have nothing to show. */
export function firstFeedShapes(c: HomeFeedConfig): FeedShape[] {
  const n = Math.min(c.rowsPerLoad, c.maxRows)
  const sure = c.rowOrder === 'fixed' ? c.kinds.filter(k => k !== 'recent' && k !== 'because').slice(0, n).map(shapeOf) : []
  return [...sure, ...Array<FeedShape>(n - sure.length).fill('products')]
}
