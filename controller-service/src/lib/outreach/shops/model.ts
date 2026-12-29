import type { MailState } from '../mail/model'
import type { ShopWay } from './contact-rules'

// Shops from the open map that could open a store. Client-safe: no DB, no env.

export const SHOPS_API = '/api/admin/ecom/outreach/shops'
/** Asked for by the map's licence wherever its data is shown. */
export const MAP_CREDIT = { text: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' }
/** Most shops one search reads. */
export const SHOPS_PER_SEARCH = 3000
/** The map's server is run by volunteers and all our searches come from one address: a fair share of it. */
export const SHOP_SEARCHES_PER_HOUR = 30
/** A listed shop nobody contacted is deleted after this long without being found again. */
export const SHOP_KEEP_DAYS = 180
/** A dropped shop keeps its map reference only after this long. */
export const SHOP_DROPPED_DAYS = 30
export const SHOPS_PAGE_SIZE = 25

/** What a shop sells, by the map's `shop` values: goods a store can send. No services, medicine, alcohol, tobacco or weapons. */
export const SHOP_TRADES = {
  clothes: ['clothes', 'fashion', 'boutique', 'fabric', 'sewing', 'wool'],
  shoes: ['shoes', 'bag', 'leather'],
  jewellery: ['jewelry', 'watches', 'fashion_accessories'],
  beauty: ['cosmetics', 'perfumery', 'hairdresser_supply'],
  gifts: ['gift', 'toys', 'craft', 'art', 'frame', 'pottery', 'party', 'candles', 'games', 'hobby', 'model', 'collector'],
  home: ['furniture', 'interior_decoration', 'houseware', 'household_linen', 'bed', 'carpet', 'curtain', 'kitchen', 'lighting', 'bathroom_furnishing', 'tiles'],
  food: ['bakery', 'pastry', 'confectionery', 'chocolate', 'tea', 'coffee', 'spices', 'nuts', 'health_food', 'deli', 'food'],
  grocery: ['supermarket', 'convenience', 'grocery', 'general'],
  electronics: ['electronics', 'mobile_phone', 'computer', 'appliance', 'hifi', 'camera', 'video_games'],
  hardware: ['hardware', 'doityourself', 'electrical', 'paint', 'tools'],
  books: ['books', 'stationery', 'comics'],
  sports: ['sports', 'outdoor', 'bicycle', 'fishing', 'golf', 'surf'],
  music: ['musical_instrument', 'music'],
  baby: ['baby_goods'],
  pets: ['pet', 'pet_food'],
  garden: ['garden_centre', 'florist', 'agrarian'],
  auto: ['car_parts', 'motorcycle_parts', 'tyres'],
} as const satisfies Record<string, readonly string[]>

export type ShopTrade = keyof typeof SHOP_TRADES
export const TRADES = Object.keys(SHOP_TRADES) as ShopTrade[]

const BY_VALUE = new Map<string, ShopTrade>(TRADES.flatMap(t => SHOP_TRADES[t].map(v => [v, t] as const)))
export const tradeOf = (value: string | undefined): ShopTrade | null => BY_VALUE.get(value ?? '') ?? null

/** One shop as read from the map. */
export interface MapShop {
  /** node/123, way/45: the map's own reference. */
  ref: string
  name: string
  trade: ShopTrade
  city: string | null
  address: string | null
  language: string
  phone: string | null
  email: string | null
  /** The shop's own site. */
  website: string | null
  /** Its page on a network or a directory. */
  social: string | null
  /** Opening hours as the map writes them ("Mo-Sa 10:00-20:00"); hours.ts reads them. */
  hours: string | null
  way: ShopWay
  /** Last change on the map, ISO. */
  listedAt: string | null
}

/** Why a shop of the search is not kept. */
export const LEFT_OUT = ['chain', 'unfit', 'website', 'noWay', 'repeat', 'known'] as const
export type LeftOut = Record<(typeof LEFT_OUT)[number], number>

export interface ShopSearchResult {
  /** On the map with the trades, state and kind of contact asked for. */
  found: number
  added: number
  /** On the list before, brought up to date. */
  updated: number
  left: LeftOut
  /** The map had more than one search reads. */
  cut: boolean
}

export const SHOP_STATUSES = ['found', 'dropped'] as const
export type ShopStatus = (typeof SHOP_STATUSES)[number]

export interface ShopRow extends MapShop {
  id: string
  country: string
  region: string
  status: ShopStatus
  createdAt: string
  /** What a person saw about the address on the shop's own page. */
  seen: { note: string; by: string; at: string } | null
  /** Where our mails to it stand. */
  mail: MailState | null
}

export interface ShopList {
  rows: ShopRow[]
  total: number
  page: number
  pageSize: number
}

export const mapUrl = (ref: string) => `https://www.openstreetmap.org/${ref}`
