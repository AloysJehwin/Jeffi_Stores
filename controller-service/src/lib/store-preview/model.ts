import type { SampleCatalog } from '@/lib/site/data/types'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'

// A store preview: a shop's own name, colours and a few products in a ready-made design, on a link nobody can guess,
// before anybody signs up or pays. Client-safe: no DB, no env. docs/STORE_PREVIEWS.md.

export const PREVIEWS_API = '/api/admin/ecom/outreach/store-previews'
/** The visitor's own calls: opened, removed. */
export const previewApi = (token: string) => `/api/ecom/store-preview/${token}`
/** On the ecom host. */
export const previewPath = (token: string) => `/store-preview/${token}`
/** The picture of the shop front, for link cards and mails. */
export const PICTURE_SIZE = { width: 1200, height: 630 }
/** Added to a link staff open, so their own visits don't count. */
export const STAFF_VISIT = '#staff'

/** The lists a preview's shop can come from (`source`), its id there being `sourceRef`; null when it was made by hand. */
export const FROM_SHOP_LIST = 'shop_list'
export const FROM_CONTACT = 'contact'

export const PREVIEW_TOKEN = /^[A-Za-z0-9_-]{22}$/
/** Open for this long after it was made. */
export const PREVIEW_DAYS = 30
/** An ended one nobody took is deleted after this many days more. */
export const PREVIEW_KEEP_DAYS = 30
export const PREVIEWS_PAGE_SIZE = 25
export const NAME_MAX = 60
export const OWN_PRODUCTS_MAX = 24
/** From this many products of its own on, a preview shows no examples beside them. */
export const OWN_PRODUCTS_ALONE = 8
/** Products a preview is filled up to with examples. */
export const PRODUCTS_SHOWN = 12

/** One of the shop's own products. */
export interface PreviewProduct {
  name: string
  /** In the shop's currency. */
  price?: number | null
  category?: string | null
  description?: string | null
  /** On our own media host; any other address is left out. */
  picture?: string | null
}

/** What a preview is made from: plain inputs, so a page, a call or a workflow step can make one. */
export interface PreviewInput {
  name: string
  trade: ShopTrade
  country: string
  city?: string | null
  /** The language of the bar around the preview. */
  language?: string | null
  /** "#7b1e3a", "maroon", "red and gold": the main colour first. */
  colours?: string | null
  /** On our own media host. */
  logo?: string | null
  /** A ready-made design (`minimalist.ocean`); chosen by trade when left out. */
  theme?: string | null
  products?: PreviewProduct[]
  /** Where the shop comes from (`shop_list`) and its id there: one preview per shop, made again on the same link. */
  source?: string | null
  sourceRef?: string | null
}

export interface PreviewLook {
  theme: string
  /** The shop's own colours, over the design's. */
  primary?: string
  accent?: string
  logo?: string
}

export interface StorePreview {
  id: string
  token: string
  name: string
  trade: ShopTrade
  city: string | null
  country: string
  language: string
  look: PreviewLook
  /** Prices in the shop's currency; the shop's own products first. */
  catalog: SampleCatalog
  ownProducts: number
  revision: number
  /** Still looking for pictures. */
  filling: boolean
  /** We know which shop it is, so removing it also ends all contact. */
  knowsShop: boolean
  /** The link works until then. */
  expiresAt: string
}

/** Where a preview stands, for the console. */
export const PREVIEW_STATES = ['made', 'opened', 'taken', 'ended', 'removed'] as const
export type PreviewState = (typeof PREVIEW_STATES)[number]

export interface PreviewRow {
  id: string
  token: string
  name: string
  trade: ShopTrade
  city: string | null
  country: string
  language: string
  ownProducts: number
  state: PreviewState
  /** Still looking for pictures. */
  filling: boolean
  opened: number
  lastOpenedAt: string | null
  takenAt: string | null
  expiresAt: string
  createdAt: string
}

export interface PreviewList<R extends PreviewRow = PreviewRow> {
  rows: R[]
  total: number
  page: number
  pageSize: number
}

/** A row as the console gets it: with the address to pass on. */
export interface PreviewLink extends PreviewRow {
  url: string
}

/** The answer to a new one. */
export interface MadePreview {
  id: string
  url: string
  /** Still looking for pictures. */
  filling: boolean
  expiresAt: string
}
