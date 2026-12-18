// "Find businesses": Indian business listings from the Google Places API (New) for Outreach lists. Client-safe: no DB,
// no env. docs/plans/OUTREACH_AGENTS.md (Lead sources) has the policy.

/** Text Search (New) returns at most 60 places over three pages of 20. */
export const PLACES_MAX_RESULTS = 60
export const PLACES_PAGE_SIZE = 20
/** USD per 1,000 requests: Text Search Enterprise (phone, website and rating count sit in that field set), first tier,
 *  global list price. Accounts billed in India and the monthly free calls pay less, so this is an upper bound. */
export const PLACES_PRICE_PER_1000_USD = 35
/** Places details (name, phone, address, Maps link) are kept this long; the place id may be kept indefinitely. */
export const PLACES_CACHE_DAYS = 30
/** A search's preview rows are kept this long for the admin to pick from. */
export const PLACES_PREVIEW_HOURS = 24
/** Searches the whole program may run in an hour (each one is billed). */
export const PLACES_SEARCHES_PER_HOUR = 30

export const clampResults = (n: number) => Math.min(Math.max(Math.round(Number.isFinite(n) ? n : 0), 1), PLACES_MAX_RESULTS)

/** Requests a search for up to `maxResults` places makes at most (one per page). */
export const placesRequests = (maxResults: number) => Math.ceil(clampResults(maxResults) / PLACES_PAGE_SIZE)

export interface PlacesCost {
  requests: number
  usd: number
  inr: number
}

export function placesCost(requests: number, usdInr: number): PlacesCost {
  const usd = (requests * PLACES_PRICE_PER_1000_USD) / 1000
  return { requests, usd: Math.round(usd * 10000) / 10000, inr: Math.round(usd * usdInr * 100) / 100 }
}

/** The most a search can cost, shown before it runs. */
export const estimatePlacesCost = (maxResults: number, usdInr: number): PlacesCost => placesCost(placesRequests(maxResults), usdInr)

/** Why a place can or cannot be added. Only `new` is selectable. */
export const PLACE_VERDICTS = ['new', 'exists', 'suppressed', 'no_mobile', 'has_website', 'closed', 'repeat'] as const
export type PlaceVerdict = (typeof PLACE_VERDICTS)[number]

/** One place as Text Search returned it (only the masked fields). */
export interface PlaceHit {
  placeId: string
  name: string
  address: string | null
  /** nationalPhoneNumber as Google formats it. */
  phone: string | null
  website: string | null
  types: string[]
  businessStatus: string | null
  ratingCount: number | null
  mapsUrl: string | null
}

export interface PlacePreviewRow extends PlaceHit {
  /** The E.164 Indian mobile, when the listing has one. */
  mobile: string | null
  verdict: PlaceVerdict
  /** exists: the contact's status. */
  contactStatus?: string | null
}

export interface PlacesSettings {
  /** Providers › Registry switch for Google Places. */
  enabled: boolean
  /** The key's env var is set on the controller. */
  configured: boolean
  env: string
  usdInr: number
  pricePer1000Usd: number
  maxResults: number
  pageSize: number
  cacheDays: number
  previewHours: number
}

export interface PlacesSearchResult {
  searchId: string
  fetchedAt: string
  query: string
  area: string
  cost: PlacesCost
  rows: PlacePreviewRow[]
}

export const PLACES_API = '/api/admin/ecom/outreach/lists/places'

/** Kinds of small business the search field predicts. They are sent to Google as typed, so they stay in English. */
export const PLACES_SUGGESTIONS = [
  'hardware store', 'boutique', 'tailor', 'beauty parlour', 'salon', 'sweet shop', 'bakery', 'mobile repair shop',
  'electrical shop', 'furniture shop', 'stationery shop', 'gift shop', 'optician', 'jewellery shop', 'saree shop',
  'grocery store', 'restaurant', 'caterer', 'photo studio', 'printing press', 'tuition centre', 'gym', 'yoga studio',
  'car repair', 'bike repair', 'interior designer', 'florist', 'pet shop', 'paint shop', 'sanitary ware shop',
] as const

/** Predictions for what is typed (prefix matches first), else the first few. */
export function placesSuggestions(typed: string, limit = 6): string[] {
  const q = typed.trim().toLowerCase()
  if (!q) return PLACES_SUGGESTIONS.slice(0, limit)
  const starts = PLACES_SUGGESTIONS.filter(s => s.startsWith(q))
  const has = PLACES_SUGGESTIONS.filter(s => !s.startsWith(q) && s.includes(q))
  return [...starts, ...has].filter(s => s !== q).slice(0, limit)
}
