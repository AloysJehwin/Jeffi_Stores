import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pool = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => pool }))

import { PLACES_FIELD_MASK, PlacesError, placesProvider, searchText, testPlacesKey, toHit } from '@controller/lib/outreach/places/client'

const KEY = 'AIzaFAKEKEY0123456789'
const ID = (n: number) => `ChIJplace${String(n).padStart(6, '0')}`
const place = (n: number, o: Record<string, unknown> = {}) => ({
  id: ID(n), displayName: { text: `Shop ${n}` }, formattedAddress: `${n} MG Road, Raipur`, nationalPhoneNumber: '098765 43210',
  types: ['hardware_store', 'store'], primaryType: 'hardware_store', primaryTypeDisplayName: { text: 'Hardware store', languageCode: 'en' },
  businessStatus: 'OPERATIONAL', userRatingCount: 12, googleMapsUri: `https://maps.google.com/?cid=${n}`, ...o,
})
const page = (from: number, count: number, next?: string) => ({ places: Array.from({ length: count }, (_, i) => place(from + i)), ...(next ? { nextPageToken: next } : {}) })

let replies: (() => Response)[] = []
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
  const next = replies.shift()
  if (!next) throw new Error('no reply queued')
  return next()
})
const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const fail = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status })
const sent = (i: number) => ({ url: fetchMock.mock.calls[i][0], init: fetchMock.mock.calls[i][1]!, body: JSON.parse(String(fetchMock.mock.calls[i][1]!.body)) })

beforeEach(() => {
  replies = []
  fetchMock.mockClear()
  pool.query.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('searchText', () => {
  it('posts to Places Text Search with the key in a header and the listing-only field mask', async () => {
    replies = [ok(page(1, 3))]
    const out = await searchText(KEY, 'hardware store in Raipur', 20)
    const { url, init, body } = sent(0)
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText')
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers['X-Goog-Api-Key']).toBe(KEY)
    expect(headers['X-Goog-FieldMask']).toBe(PLACES_FIELD_MASK)
    expect(PLACES_FIELD_MASK.split(',')).toEqual([
      'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber', 'places.websiteUri',
      'places.types', 'places.primaryType', 'places.primaryTypeDisplayName', 'places.businessStatus', 'places.userRatingCount',
      'places.googleMapsUri', 'nextPageToken',
    ])
    expect(body).toEqual({ textQuery: 'hardware store in Raipur', pageSize: 20, regionCode: 'IN', languageCode: 'en' })
    expect(String(url) + JSON.stringify(body)).not.toContain(KEY)
    expect(out.requests).toBe(1)
    expect(out.places.map(p => p.placeId)).toEqual([ID(1), ID(2), ID(3)])
    expect(out.places[0]).toEqual({
      placeId: ID(1), name: 'Shop 1', address: '1 MG Road, Raipur', phone: '098765 43210', website: null, types: ['hardware_store', 'store'],
      primaryType: 'hardware_store', primaryTypeLabel: 'Hardware store', businessStatus: 'OPERATIONAL', ratingCount: 12, mapsUrl: 'https://maps.google.com/?cid=1',
    })
  })

  it('pages with the same parameters plus the token, and stops at the cap', async () => {
    replies = [ok(page(1, 20, 'tok-2')), ok(page(21, 20, 'tok-3')), ok(page(41, 20, 'tok-4'))]
    const out = await searchText(KEY, 'tailor in Pune', 40)
    expect(out.requests).toBe(2)
    expect(out.places).toHaveLength(40)
    expect(sent(1).body).toEqual({ textQuery: 'tailor in Pune', pageSize: 20, regionCode: 'IN', languageCode: 'en', pageToken: 'tok-2' })
    expect(replies).toHaveLength(1)
  })

  it('stops on the last page and asks only for what the cap needs', async () => {
    replies = [ok(page(1, 5))]
    expect((await searchText(KEY, 'q', 60)).requests).toBe(1)
    replies = [ok(page(1, 7, 'more'))]
    const small = await searchText(KEY, 'q', 7)
    expect(sent(1).body.pageSize).toBe(7)
    expect(small.requests).toBe(1)
  })

  it('clamps the cap to 1..60 and drops repeats and bad ids', async () => {
    replies = [ok({ places: [place(1), place(1), place(2, { id: 'bad id!' }), place(3)], nextPageToken: 'a' }), ok(page(4, 20, 'b')), ok(page(24, 20, 'c')), ok(page(44, 20, 'd'))]
    const out = await searchText(KEY, 'q', 500)
    expect(out.requests).toBe(3)
    expect(new Set(out.places.map(p => p.placeId)).size).toBe(out.places.length)
    expect(out.places.map(p => p.placeId)).not.toContain('bad id!')
    replies = [ok(page(1, 1))]
    await searchText(KEY, 'q', 0)
    expect(sent(3).body.pageSize).toBe(1)
  })

  it('maps Google errors to a PlacesError without the key', async () => {
    replies = [fail(400, { error: { message: `API key not valid: ${KEY}`, status: 'INVALID_ARGUMENT' } })]
    const bad = await searchText(KEY, 'q', 20).catch(e => e)
    expect(bad).toBeInstanceOf(PlacesError)
    expect(bad.status).toBe(502)
    expect(bad.message).toMatch(/rejected the Places key/)
    expect(bad.message).not.toContain(KEY)

    replies = [fail(403, { error: { message: 'Places API (New) has not been used' } })]
    expect((await searchText(KEY, 'q', 20).catch(e => e)).message).toMatch(/enabled for this key/)

    replies = [fail(429, { error: { status: 'RESOURCE_EXHAUSTED' } })]
    const quota = await searchText(KEY, 'q', 20).catch(e => e)
    expect(quota.status).toBe(429)
    expect(quota.message).toMatch(/quota/)

    replies = [() => new Response('upstream', { status: 500 })]
    expect((await searchText(KEY, 'q', 20).catch(e => e)).message).toBe('Google Places failed: HTTP 500')
  })

  it('reports an unreachable Google as a 504', async () => {
    replies = [() => {
      throw new TypeError('fetch failed')
    }]
    const e = await searchText(KEY, 'q', 20).catch(x => x)
    expect(e).toBeInstanceOf(PlacesError)
    expect(e.status).toBe(504)
  })
})

describe('toHit', () => {
  it('keeps listing fields only and validates what it keeps', () => {
    expect(toHit({ id: 'short' })).toBeNull()
    expect(toHit({})).toBeNull()
    const h = toHit({ ...place(1), googleMapsUri: 'javascript:alert(1)', userRatingCount: Number.NaN, types: ['a', 3, ...Array(20).fill('b')], reviews: [{ text: 'x' }] })!
    expect(h.mapsUrl).toBeNull()
    expect(h.ratingCount).toBeNull()
    expect(h.types).toHaveLength(10)
    expect(h).not.toHaveProperty('reviews')
    expect(toHit({ id: ID(9) })).toMatchObject({ name: '', address: null, phone: null, website: null, primaryType: null, primaryTypeLabel: null, businessStatus: null })
  })
})

describe('placesProvider', () => {
  it('defaults to on with GOOGLE_PLACES_API_KEY when the registry has no row', async () => {
    vi.stubEnv('GOOGLE_PLACES_API_KEY', ` ${KEY} `)
    pool.query.mockResolvedValue({ rows: [] })
    expect(await placesProvider()).toEqual({ enabled: true, env: 'GOOGLE_PLACES_API_KEY', key: KEY })
  })

  it('follows the row, but only to a Places or PROVIDER_* env var', async () => {
    vi.stubEnv('PROVIDER_PLACES_ALT', 'alt-key')
    vi.stubEnv('DATABASE_URL', 'postgres://secret')
    pool.query.mockResolvedValueOnce({ rows: [{ enabled: false, credentials: { api_key: 'PROVIDER_PLACES_ALT' } }] })
    expect(await placesProvider()).toEqual({ enabled: false, env: 'PROVIDER_PLACES_ALT', key: 'alt-key' })
    pool.query.mockResolvedValueOnce({ rows: [{ enabled: true, credentials: { api_key: 'DATABASE_URL' } }] })
    const p = await placesProvider()
    expect(p.env).toBe('GOOGLE_PLACES_API_KEY')
    expect(p.key).not.toBe('postgres://secret')
  })

  it('treats an unreadable registry as no row, and an unset key as null', async () => {
    vi.stubEnv('GOOGLE_PLACES_API_KEY', '')
    pool.query.mockRejectedValue(new Error('relation does not exist'))
    expect(await placesProvider()).toEqual({ enabled: true, env: 'GOOGLE_PLACES_API_KEY', key: null })
  })
})

describe('testPlacesKey', () => {
  it('asks for ids only, which Google does not bill', async () => {
    replies = [ok({ places: [{ id: ID(1) }] })]
    expect(await testPlacesKey(KEY)).toEqual({ ok: true, message: expect.stringMatching(/accepted the key \(1 place/) })
    expect((sent(0).init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe('places.id')
    expect(sent(0).body.pageSize).toBe(1)
  })

  it('returns the reason without throwing', async () => {
    replies = [fail(400, { error: { message: `API key not valid ${KEY}` } })]
    const out = await testPlacesKey(KEY)
    expect(out.ok).toBe(false)
    expect(out.message).not.toContain(KEY)
  })
})
