import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { PLACES_PAGE_SIZE, clampResults, type PlaceHit } from './model'

// Google Places API (New) Text Search, the official API only: no Maps, JustDial or IndiaMART pages are ever fetched.
// The key comes from the env var the Providers › Registry row names (both secret stores feed it); it is sent only to
// places.googleapis.com, in a header, and never logged or returned.

const ENDPOINT = 'https://places.googleapis.com/v1/places:searchText'
export const DEFAULT_PLACES_ENV = 'GOOGLE_PLACES_API_KEY'
// A row may only name this key or a PROVIDER_* one: no other platform secret can be sent to Google.
const ENV_RE = /^(GOOGLE_PLACES_API_KEY|PROVIDER_[A-Z0-9_]{2,60})$/
const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,300}$/
const TIMEOUT_MS = 15_000

/** Business listing fields only (Text Search Enterprise; the type fields are Pro, inside it): no reviews, photos or people. */
export const PLACES_FIELD_MASK = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber', 'places.websiteUri',
  'places.types', 'places.primaryType', 'places.primaryTypeDisplayName', 'places.businessStatus', 'places.userRatingCount',
  'places.googleMapsUri', 'nextPageToken',
].join(',')

export class PlacesError extends Error {
  constructor(message: string, public status = 502) {
    super(message)
    this.name = 'PlacesError'
  }
}

export interface PlacesProvider {
  enabled: boolean
  env: string
  key: string | null
}

/** The registry row (kind places, slug google_places); no row means on, with the default env var. */
export async function placesProvider(): Promise<PlacesProvider> {
  const r = await controlPlanePool()
    .query<{ enabled: boolean; credentials: Record<string, unknown> | null }>(`SELECT enabled, credentials FROM provider_registry WHERE kind = 'places' AND slug = 'google_places'`)
    .catch(() => ({ rows: [] as { enabled: boolean; credentials: Record<string, unknown> | null }[] }))
  const row = r.rows[0]
  const named = row?.credentials?.api_key
  const env = typeof named === 'string' && ENV_RE.test(named) ? named : DEFAULT_PLACES_ENV
  return { enabled: row ? row.enabled !== false : true, env, key: process.env[env]?.trim() || null }
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

export function toHit(p: Record<string, any>): PlaceHit | null {
  const placeId = str(p?.id)
  if (!placeId || !PLACE_ID_RE.test(placeId)) return null
  return {
    placeId,
    name: str(p.displayName?.text) ?? '',
    address: str(p.formattedAddress),
    phone: str(p.nationalPhoneNumber),
    website: str(p.websiteUri),
    types: Array.isArray(p.types) ? p.types.filter((t: unknown): t is string => typeof t === 'string').slice(0, 10) : [],
    primaryType: str(p.primaryType),
    primaryTypeLabel: str(p.primaryTypeDisplayName?.text),
    businessStatus: str(p.businessStatus),
    ratingCount: typeof p.userRatingCount === 'number' && Number.isFinite(p.userRatingCount) ? p.userRatingCount : null,
    mapsUrl: str(p.googleMapsUri)?.startsWith('https://') ? str(p.googleMapsUri) : null,
  }
}

/** Google's error message without the key, should it echo it. */
async function failure(res: Response, key: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; status?: string } } | null
  const msg = (body?.error?.message || body?.error?.status || `HTTP ${res.status}`).split(key).join('[key]').slice(0, 300)
  if (res.status === 400 && /api key/i.test(msg)) return `Google rejected the Places key: ${msg}`
  if (res.status === 403) return `Google refused the request (is the Places API (New) enabled for this key?): ${msg}`
  if (res.status === 429) return `Google's Places quota is used up for now: ${msg}`
  return `Google Places failed: ${msg}`
}

async function post(key: string, body: Record<string, unknown>, fieldMask: string): Promise<Record<string, any>> {
  let res: Response
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fieldMask },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch {
    throw new PlacesError('Could not reach Google Places. Try again in a minute.', 504)
  }
  if (!res.ok) throw new PlacesError(await failure(res, key), res.status === 429 ? 429 : 502)
  return ((await res.json().catch(() => ({}))) ?? {}) as Record<string, any>
}

/** Pages through Text Search until `maxResults` places or the last page. `requests` is what Google bills. */
export async function searchText(key: string, textQuery: string, maxResults: number): Promise<{ places: PlaceHit[]; requests: number }> {
  const max = clampResults(maxResults)
  // Every page repeats the first request's parameters, as the page token requires.
  const base = { textQuery, pageSize: Math.min(PLACES_PAGE_SIZE, max), regionCode: 'IN', languageCode: 'en' }
  const places: PlaceHit[] = []
  const seen = new Set<string>()
  let requests = 0
  let pageToken: string | null = null
  do {
    const data = await post(key, pageToken ? { ...base, pageToken } : base, PLACES_FIELD_MASK)
    requests++
    for (const raw of Array.isArray(data.places) ? data.places : []) {
      const hit = toHit(raw)
      if (hit && !seen.has(hit.placeId)) {
        seen.add(hit.placeId)
        places.push(hit)
      }
    }
    pageToken = str(data.nextPageToken)
  } while (pageToken && places.length < max && requests < Math.ceil(max / PLACES_PAGE_SIZE))
  return { places: places.slice(0, max), requests }
}

/** A key check that costs nothing: ids only (Text Search Essentials IDs Only is not billed). */
export async function testPlacesKey(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const data = await post(key, { textQuery: 'hardware store in Raipur', pageSize: 1, regionCode: 'IN' }, 'places.id')
    return { ok: true, message: `Google Places accepted the key (${Array.isArray(data.places) ? data.places.length : 0} place returned).` }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'The test failed.' }
  }
}
