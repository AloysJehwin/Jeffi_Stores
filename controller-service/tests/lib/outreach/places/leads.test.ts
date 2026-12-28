import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const client = { query: vi.fn(), release: vi.fn() }
  return {
    client,
    pool: { query: vi.fn(), connect: vi.fn(async () => client) },
    provider: vi.fn(),
    search: vi.fn(),
    suppressed: vi.fn(),
    event: vi.fn(),
    getList: vi.fn(),
    recordSync: vi.fn(),
    spec: vi.fn(),
  }
})
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => h.pool }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: vi.fn(async () => ({ rate: 84 })) }))
vi.mock('@/lib/filters/outreach-access', () => ({ assertOutreachAccess: vi.fn() }))
vi.mock('@controller/lib/outreach/places/client', async orig => ({ ...(await orig<object>()), placesProvider: h.provider, searchText: h.search }))
vi.mock('@controller/lib/outreach/suppress', () => ({ suppressedAmong: h.suppressed }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: h.event }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: h.getList, recordSync: h.recordSync }))
vi.mock('@controller/lib/outreach/list-schema', () => ({ agentListSpec: h.spec }))
vi.mock('@controller/lib/outreach/lead-facts', () => ({ unlessSaid: (_t: string, _c: string, _k: string, incoming: string) => incoming }))

import { PlacesError } from '@controller/lib/outreach/places/client'
import { addFromSearch, classify, known, ownWebsite, previewSearch, sweepPlacesCache, type Known } from '@controller/lib/outreach/places/leads'
import { clampResults, estimatePlacesCost, placeCategory, placesCost, placesRequests, placesSuggestions, type PlaceHit } from '@controller/lib/outreach/places/model'
import { OUTREACH_CONTACTS_ENTITY } from '@/lib/filters/entities/outreach-contacts'

const PROGRAM = 'showcase-offer'
const SEARCH = '11111111-2222-4333-8444-555555555555'
const id = (n: number) => `ChIJplace${String(n).padStart(6, '0')}`
const mobile = (n: number) => `+9198765${String(n).padStart(5, '0')}`
const hit = (n: number, o: Partial<PlaceHit> = {}): PlaceHit => ({
  placeId: id(n), name: `Shop ${n}`, address: `${n} MG Road`, phone: `098765 ${String(n).padStart(5, '0')}`, website: null, types: ['store'],
  businessStatus: 'OPERATIONAL', ratingCount: 3, mapsUrl: `https://maps.google.com/?cid=${n}`, ...o,
})
const none = (): Known => ({ byPlace: new Map(), byPhone: new Map(), suppressed: new Set() })
const actor = { id: 'a1', label: 'admin@jeffi' }

type Route = [RegExp, (params: unknown[]) => unknown]
const answer = (routes: Route[]) => async (sql: string, params: unknown[] = []) => {
  const r = routes.find(([re]) => re.test(sql))
  return (r ? r[1](params) : { rows: [], rowCount: 0 }) as { rows: unknown[] }
}
const sqlOf = (fn: { mock: { calls: unknown[][] } }, re: RegExp) => fn.mock.calls.filter(c => re.test(String(c[0])))

beforeEach(() => {
  vi.clearAllMocks()
  h.pool.query.mockReset()
  h.client.query.mockReset()
  h.suppressed.mockResolvedValue(new Set())
  h.provider.mockResolvedValue({ enabled: true, env: 'GOOGLE_PLACES_API_KEY', key: 'k' })
})

describe('model', () => {
  it('clamps, counts requests and prices a search', () => {
    expect([clampResults(0), clampResults(7.4), clampResults(500), clampResults(Number.NaN)]).toEqual([1, 7, 60, 1])
    expect([placesRequests(1), placesRequests(20), placesRequests(21), placesRequests(60)]).toEqual([1, 1, 2, 3])
    expect(placesCost(3, 84)).toEqual({ requests: 3, usd: 0.105, inr: 8.82 })
    expect(estimatePlacesCost(40, 84)).toEqual(placesCost(2, 84))
  })

  it('predicts business kinds, prefix matches first', () => {
    expect(placesSuggestions('')).toHaveLength(6)
    expect(placesSuggestions('b')[0]).toBe('boutique')
    expect(placesSuggestions('shop').every(s => s.includes('shop'))).toBe(true)
    expect(placesSuggestions('tailor')).not.toContain('tailor')
    expect(placesSuggestions('zzz')).toEqual([])
  })

  it("names the category from the place's own type, the query only when it has none", () => {
    expect(placeCategory({ types: ['cell_phone_store', 'store'], primaryType: 'cell_phone_store', primaryTypeLabel: 'Cell phone store' }, 'sweet shops')).toBe('Cell phone store')
    expect(placeCategory({ types: ['store'], primaryType: 'cell_phone_store' }, 'sweet shops')).toBe('Cell phone store')
    expect(placeCategory({ types: ['point_of_interest', 'establishment', 'store', 'sweet_shop'] }, 'bakery')).toBe('Sweet shop')
    expect(placeCategory({ types: ['store', 'electronics_store'], primaryType: 'store', primaryTypeLabel: 'Store' }, 'q')).toBe('Electronics store')
    expect(placeCategory({ types: ['point_of_interest', 'establishment'], primaryType: null, primaryTypeLabel: null }, 'sweet shops')).toBe('sweet shops')
    expect(placeCategory({ types: [] }, 'sweet shops')).toBe('sweet shops')
  })
})

describe('ownWebsite', () => {
  it('does not count social, listing and Google pages as a website', () => {
    for (const u of ['https://www.facebook.com/shop', 'https://instagram.com/x', 'https://wa.me/919876543210', 'https://www.justdial.com/x', 'https://shop.business.site', 'https://g.page/x', 'https://linktr.ee/x']) {
      expect(ownWebsite(u)).toBe(false)
    }
    expect(ownWebsite('https://srihardware.in')).toBe(true)
    expect(ownWebsite('https://notfacebook.com')).toBe(true)
    expect(ownWebsite('not a url')).toBe(false)
    expect(ownWebsite(null)).toBe(false)
  })
})

describe('classify (dedupe)', () => {
  it('gives each place one verdict, in order of precedence', () => {
    const k: Known = {
      byPlace: new Map([[id(1), 'called']]),
      byPhone: new Map([[mobile(5), 'queued']]),
      suppressed: new Set([mobile(4)]),
    }
    const rows = classify([
      hit(1, { businessStatus: 'CLOSED_PERMANENTLY' }),
      hit(2, { businessStatus: 'CLOSED_TEMPORARILY' }),
      hit(3, { phone: '011 2345 6789' }),
      hit(4, { website: 'https://x.in' }),
      hit(5),
      hit(6, { website: 'https://six.in' }),
      hit(7, { website: 'https://facebook.com/seven' }),
      hit(8, { phone: '98765 00007' }),
      hit(9, { businessStatus: null }),
    ], k)
    expect(rows.map(r => r.verdict)).toEqual(['exists', 'closed', 'no_mobile', 'suppressed', 'exists', 'has_website', 'new', 'repeat', 'new'])
    expect(rows[0].contactStatus).toBe('called')
    expect(rows[4].contactStatus).toBe('queued')
    expect(rows[6].mobile).toBe(mobile(7))
    expect(rows[2].mobile).toBeNull()
  })

  it('reads contacts by phone and place id, and the suppression list', async () => {
    h.suppressed.mockResolvedValue(new Set([mobile(2)]))
    const db = { query: vi.fn(async () => ({ rows: [{ phone: mobile(1), place_id: id(1), status: 'queued' }, { phone: mobile(3), place_id: null, status: 'new' }] })) }
    const k = await known(PROGRAM, [hit(1), hit(2), hit(3, { phone: null })], db)
    expect(db.query).toHaveBeenCalledWith(expect.stringMatching(/phone = ANY\(\$2::text\[\]\) OR place_id = ANY\(\$3::text\[\]\)/), [PROGRAM, [mobile(1), mobile(2)], [id(1), id(2), id(3)]])
    expect(h.suppressed).toHaveBeenCalledWith([mobile(1), mobile(2)])
    expect([...k.byPlace]).toEqual([[id(1), 'queued']])
    expect([...k.byPhone.keys()]).toEqual([mobile(1), mobile(3)])
    expect(k.suppressed.has(mobile(2))).toBe(true)
  })
})

describe('previewSearch', () => {
  const run = () => previewSearch({ program: PROGRAM, query: 'hardware store', area: 'Raipur', maxResults: 20, actor })

  it('refuses when switched off, without a key, or over the hourly cap, before calling Google', async () => {
    h.provider.mockResolvedValueOnce({ enabled: false, env: 'GOOGLE_PLACES_API_KEY', key: 'k' })
    expect(await run().catch(e => [e instanceof PlacesError, e.status])).toEqual([true, 409])
    h.provider.mockResolvedValueOnce({ enabled: true, env: 'GOOGLE_PLACES_API_KEY', key: null })
    const noKey = await run().catch(e => e)
    expect(noKey.status).toBe(503)
    expect(noKey.message).toMatch(/GOOGLE_PLACES_API_KEY is not set/)
    h.pool.query.mockImplementation(answer([[/count\(\*\)/, () => ({ rows: [{ n: 30 }] })]]))
    expect((await run().catch(e => e)).status).toBe(429)
    expect(h.search).not.toHaveBeenCalled()
  })

  it('searches, classifies, refreshes known contacts and stores the preview without the verdicts', async () => {
    h.search.mockResolvedValue({ places: [hit(1), hit(2), hit(3, { phone: null })], requests: 1 })
    h.pool.query.mockImplementation(answer([
      [/count\(\*\)/, () => ({ rows: [{ n: 2 }] })],
      [/SELECT phone, place_id, status/, () => ({ rows: [{ phone: mobile(2), place_id: id(2), status: 'called' }] })],
      [/UPDATE outreach_contacts SET address/, () => ({ rows: [], rowCount: 1 })],
      [/INSERT INTO outreach_place_searches/, () => ({ rows: [{ id: SEARCH }] })],
    ]))
    const out = await run()
    expect(h.search).toHaveBeenCalledWith('k', 'hardware store in Raipur', 20)
    expect(out).toMatchObject({ searchId: SEARCH, query: 'hardware store', area: 'Raipur', cost: { requests: 1, usd: 0.035, inr: 2.94 } })
    expect(out.rows.map(r => r.verdict)).toEqual(['new', 'exists', 'no_mobile'])

    const [refresh] = sqlOf(h.pool.query, /UPDATE outreach_contacts SET address/)
    expect(refresh[1]).toEqual([id(2), '2 MG Road', 'https://maps.google.com/?cid=2', expect.any(Date), PROGRAM])
    expect(sqlOf(h.pool.query, /UPDATE outreach_contacts SET address/)).toHaveLength(1)

    const [ins] = sqlOf(h.pool.query, /INSERT INTO outreach_place_searches/)
    const params = ins[1] as unknown[]
    expect(params.slice(0, 7)).toEqual([PROGRAM, 'hardware store', 'Raipur', 20, 1, 0.035, 3])
    const stored = JSON.parse(params[7] as string)
    expect(stored).toHaveLength(3)
    expect(stored[0]).not.toHaveProperty('verdict')
    expect(stored[0]).not.toHaveProperty('mobile')
    expect(h.event).toHaveBeenCalledWith(null, 'places_searched', expect.objectContaining({ actor: 'admin@jeffi' }))
  })
})

describe('addFromSearch', () => {
  const stored = [hit(1), hit(2), hit(3, { phone: null }), hit(4), hit(5, { name: '' })]
  const searchRow = (o: object = {}) => ({ id: SEARCH, program: PROGRAM, query: 'hardware store', area: 'Raipur', results: stored, created_at: '2026-12-17T05:00:00Z', ...o })
  const list = { id: 'l1', program: PROGRAM, name: 'Raipur hardware', source: 'google_places' }

  beforeEach(() => {
    h.pool.query.mockImplementation(answer([
      [/FROM outreach_place_searches WHERE id/, () => ({ rows: [searchRow()] })],
      [/SELECT phone, place_id, status/, () => ({ rows: [] })],
    ]))
    h.suppressed.mockResolvedValue(new Set([mobile(4)]))
    h.spec.mockResolvedValue({ mode: 'contacts', program: PROGRAM, skillId: null })
    h.getList.mockResolvedValue(list)
    h.client.query.mockImplementation(answer([
      [/INSERT INTO outreach_lists/, () => ({ rows: [list] })],
      [/INSERT INTO outreach_contacts/, () => ({ rows: [{ id: 'c1' }] })],
    ]))
  })

  it('adds only the ticked, new businesses from the stored search, queued like any import', async () => {
    const out = await addFromSearch({ searchId: SEARCH, placeIds: [id(1), id(3), id(4), id(5), 'ChIJforgedByClient'], name: 'Raipur hardware', actor })
    const inserts = sqlOf(h.client.query, /INSERT INTO outreach_contacts/)
    expect(inserts).toHaveLength(1)
    expect(inserts[0][0]).toMatch(/'unknown','queued',now\(\)/)
    expect(inserts[0][1]).toEqual(['l1', PROGRAM, mobile(1), 'Shop 1', 'hardware store', 'Raipur', '1 MG Road', 'google_places', JSON.stringify({ google_maps_url: 'https://maps.google.com/?cid=1', place_search_id: SEARCH }), id(1), '2026-12-17T05:00:00Z'])
    expect(out.summary).toMatchObject({ total: 4, inserted: 1, rejected: 3 })
    expect(out.summary.rejections.map(r => r.reason)).toEqual([
      expect.stringMatching(/No Indian mobile/), expect.stringMatching(/suppression list/), expect.stringMatching(/no name/),
    ])
    expect(sqlOf(h.client.query, /INSERT INTO outreach_lists/)[0][1]).toEqual([PROGRAM, 'Raipur hardware', 'google_places', null, 'a1'])
    expect(h.client.query).toHaveBeenCalledWith('COMMIT')
    expect(h.recordSync).toHaveBeenCalledWith('l1', expect.objectContaining({ new: 1, errors: 3 }))
    expect(h.client.release).toHaveBeenCalled()
  })

  it("stores the place's own type as the category, not the query", async () => {
    const phoneStore = hit(6, { types: ['cell_phone_store', 'store'], primaryType: 'cell_phone_store', primaryTypeLabel: 'Cell phone store' })
    h.pool.query.mockImplementation(answer([
      [/FROM outreach_place_searches WHERE id/, () => ({ rows: [searchRow({ query: 'sweet shops', area: 'Bengaluru', results: [phoneStore, hit(7)] })] })],
      [/SELECT phone, place_id, status/, () => ({ rows: [] })],
    ]))
    await addFromSearch({ searchId: SEARCH, placeIds: [id(6), id(7)], listId: 'l1', actor })
    const inserts = sqlOf(h.client.query, /INSERT INTO outreach_contacts/)
    expect(inserts.map(c => (c[1] as unknown[])[4])).toEqual(['Cell phone store', 'sweet shops'])
    expect(inserts.map(c => (c[1] as unknown[])[5])).toEqual(['Bengaluru', 'Bengaluru'])
  })

  it('reports a business another admin added meanwhile as already a contact', async () => {
    h.client.query.mockImplementation(answer([[/INSERT INTO outreach_contacts/, () => ({ rows: [] })]]))
    const out = await addFromSearch({ searchId: SEARCH, placeIds: [id(1)], listId: 'l1', actor })
    expect(out.summary).toMatchObject({ inserted: 0, rejected: 1 })
    expect(out.summary.rejections[0].reason).toMatch(/Already a contact/)
    expect(sqlOf(h.client.query, /INSERT INTO outreach_lists/)).toHaveLength(0)
  })

  it('404s an unknown search, 410s a cleared one, 400s nothing ticked', async () => {
    h.pool.query.mockImplementationOnce(async () => ({ rows: [] }))
    expect((await addFromSearch({ searchId: SEARCH, placeIds: [id(1)], name: 'x', actor }).catch(e => e)).status).toBe(404)
    h.pool.query.mockImplementationOnce(async () => ({ rows: [searchRow({ results: null })] }))
    expect((await addFromSearch({ searchId: SEARCH, placeIds: [id(1)], name: 'x', actor }).catch(e => e)).status).toBe(410)
    expect((await addFromSearch({ searchId: SEARCH, placeIds: ['ChIJnotInThisSearch'], name: 'x', actor }).catch(e => e)).status).toBe(400)
    expect(h.pool.connect).not.toHaveBeenCalled()
  })

  it('only adds to a Find businesses list of the same program, or a new one for a contacts agent', async () => {
    const add = (o: object) => addFromSearch({ searchId: SEARCH, placeIds: [id(1)], actor, ...o }).catch(e => e)
    h.getList.mockResolvedValueOnce({ ...list, source: 'google_sheet' })
    expect((await add({ listId: 'l2' })).message).toMatch(/Find businesses list/)
    h.getList.mockResolvedValueOnce({ ...list, program: 'other' })
    expect((await add({ listId: 'l2' })).status).toBe(404)
    expect((await add({ name: '  ' })).message).toMatch(/Name the new list/)
    h.spec.mockResolvedValueOnce({ mode: 'jobs', program: PROGRAM, skillId: 's1' })
    expect((await add({ name: 'x', skillId: 's1' })).message).toMatch(/takes jobs/)
    h.spec.mockResolvedValueOnce({ mode: 'contacts', program: 'other', skillId: 's2' })
    expect((await add({ name: 'x', skillId: 's2' })).message).toMatch(/another program/)
    expect(sqlOf(h.client.query, /INSERT INTO outreach_contacts/)).toHaveLength(0)
    expect(h.client.query).toHaveBeenCalledWith('ROLLBACK')
    expect(h.client.query).not.toHaveBeenCalledWith('COMMIT')
    expect(h.client.release).toHaveBeenCalledTimes(5)
  })
})

describe('sweepPlacesCache', () => {
  const db = (removed: unknown[], cleared: unknown[], previews: unknown[]) => ({
    query: vi.fn(answer([
      [/^\s*DELETE FROM outreach_contacts/, () => ({ rows: removed })],
      [/UPDATE outreach_contacts SET address/, () => ({ rows: cleared })],
      [/UPDATE outreach_place_searches/, () => ({ rows: previews })],
    ])),
  })

  it('removes stale never-dialled leads, strips details from the rest and clears old previews', async () => {
    const d = db([{ list_id: 'l1' }, { list_id: 'l1' }, { list_id: null }], [{ id: 'c9' }], [{ id: SEARCH }])
    expect(await sweepPlacesCache(d)).toEqual({ removed: 3, cleared: 1, previews: 1 })
    const [del] = sqlOf(d.query, /DELETE FROM outreach_contacts/)
    for (const cond of [/place_fetched_at < now\(\) - make_interval\(days => \$1\)/, /c\.status IN \('new', 'queued'\)/, /c\.attempts = 0/, /c\.last_call_id IS NULL/, /c\.consent_whatsapp_at IS NULL/, /NOT EXISTS \(SELECT 1 FROM outreach_calls/, /NOT EXISTS \(SELECT 1 FROM outreach_messages/]) {
      expect(del[0]).toMatch(cond)
    }
    expect(del[1]).toEqual([30])
    const [clear] = sqlOf(d.query, /UPDATE outreach_contacts SET address/)
    expect(clear[0]).toMatch(/- 'google_maps_url',\s+place_fetched_at = NULL/)
    for (const copy of ['{facts,address}', '{brief,address}', '{leftOut,address}', '{facts,mapsUrl}']) expect(clear[0]).toContain(copy)
    expect(clear[0]).not.toMatch(/phone|attempts|status =/)
    expect(sqlOf(d.query, /UPDATE showcase_sites/)).toHaveLength(0)
    expect(sqlOf(d.query, /UPDATE outreach_lists l SET row_count/)[0][1]).toEqual([['l1']])
    expect(sqlOf(d.query, /UPDATE outreach_place_searches/)[0][1]).toEqual([24])
    expect(h.event).toHaveBeenCalledWith(null, 'places_cache_swept', expect.objectContaining({ data: { removed: 3, cleared: 1, days: 30 } }), d)
  })

  it('takes the listing\'s map and address off a draft made from it, never an address they gave or off a live site; off one its owner holds only what still reads as the listing had it', async () => {
    const had = { addresses: ['4 FC Road, Pune', null, null], maps: ['https://maps.google.com/?cid=1', null] }
    const d = db([], [{ id: 'c7', site_id: 'site-7', listed: false, ...had }, { id: 'c8', site_id: null, listed: true, ...had }, { id: 'c9', site_id: 'site-9', listed: true, ...had }], [])
    await sweepPlacesCache(d)
    const [draft] = sqlOf(d.query, /UPDATE showcase_sites/)
    const ours = 's.owner_id IN (SELECT id FROM owners WHERE lower(email) = $2)'
    expect(draft[0]).toContain(`((d.listed AND ${ours}) OR d.addresses ? (s.business->>'address'))`)
    expect(draft[0]).toContain(`(${ours} OR d.maps ? (s.business->>'mapUrl'))`)
    // The pin goes with the map link it came from.
    expect(draft[0]).toContain(`business = (CASE WHEN (${ours} OR d.maps ? (s.business->>'mapUrl')) THEN s.business - 'mapPin' ELSE s.business END) ||`)
    expect(draft[0]).toMatch(/s\.status = 'draft'/)
    const [sites, ourOwner] = draft[1] as string[]
    expect(JSON.parse(sites)).toEqual([
      { id: 'site-7', listed: false, addresses: [], maps: ['https://maps.google.com/?cid=1'] },
      { id: 'site-9', listed: true, addresses: ['4 FC Road, Pune'], maps: ['https://maps.google.com/?cid=1'] },
    ])
    expect(ourOwner).toMatch(/^outreach-system@/)
  })

  it('records nothing when nothing was stale', async () => {
    const d = db([], [], [])
    expect(await sweepPlacesCache(d)).toEqual({ removed: 0, cleared: 0, previews: 0 })
    expect(sqlOf(d.query, /UPDATE outreach_lists/)).toHaveLength(0)
    expect(h.event).not.toHaveBeenCalled()
  })
})

describe('contacts export', () => {
  it('leaves the Google Places business name out', () => {
    const col = OUTREACH_CONTACTS_ENTITY.export!.columns.find(c => c.key === 'business')!
    expect(col.sql).toMatch(/WHEN c\.source = 'google_places' THEN NULL ELSE c\.business_name/)
  })
})
