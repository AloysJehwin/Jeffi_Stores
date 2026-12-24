import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ client: { query: vi.fn() }, region: null as null | Record<string, unknown>, stored: [] as string[] }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ withTransaction: vi.fn(async (fn: (c: unknown) => unknown) => fn(h.client)) }))
vi.mock('@/lib/shipping/zones-load', () => ({ loadShippingZones: vi.fn() }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => h.region ?? INDIA_REGION }
})

import { GET, PUT } from '@admin/app/api/(admin)/admin/shipping-zones/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { withTransaction } from '@/lib/shared/db'
import { loadShippingZones } from '@/lib/shipping/zones-load'
import { defaultsForCountry } from '@/lib/region/store-region'

const admin = { adminId: 'a1', username: 'a', role: 'admin', scopes: [] }
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const URL_ = 'http://localhost/api/admin/shipping-zones'
const get = () => GET(new NextRequest(URL_))
const put = (body: unknown) => PUT(new NextRequest(URL_, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const ID = '7b0c5d1e-1d2a-4c55-9a7a-0d5e6f7a8b9c'
const OTHER = '0f6a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b'
const EU = {
  name: 'EU',
  countries: ['fr', 'AT'],
  postcodes: [],
  baseRate: 0,
  weightBands: [{ upToKg: 2, price: 14.9 }, { upToKg: 0.5, price: 9.9 }],
  freeThreshold: null,
  transitDaysMin: 2,
  transitDaysMax: 5,
  isActive: true,
}

describe('/api/admin/shipping-zones', () => {
  beforeEach(() => {
    h.region = GERMANY
    h.stored = []
    // The SELECT reads the ids in the table; every other statement answers nothing.
    h.client.query
      .mockReset()
      .mockImplementation(async (sql: string) => (/^SELECT id/.test(sql) ? { rows: h.stored.map(id => ({ id })), rowCount: h.stored.length } : { rows: [], rowCount: 0 }))
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as never)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(loadShippingZones).mockResolvedValue([])
  })

  it('answers 401 and 403, and 404 to an Indian store', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as never)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await put({ zones: [] })).status).toBe(403)
    expect(hasScope).toHaveBeenLastCalledWith('admin', [], 'settings:write')
    expect((await get()).status).toBe(403)
    expect(hasScope).toHaveBeenLastCalledWith('admin', [], 'settings:read')
    vi.mocked(hasScope).mockReturnValue(true)
    h.region = null
    expect((await get()).status).toBe(404)
    expect((await put({ zones: [EU] })).status).toBe(404)
    expect(withTransaction).not.toHaveBeenCalled()
    expect(loadShippingZones).not.toHaveBeenCalled()
  })

  it('lists the zones with the store country and currency', async () => {
    vi.mocked(loadShippingZones).mockResolvedValue([{ id: 'z1' }] as never)
    expect(await (await get()).json()).toEqual({ zones: [{ id: 'z1' }], country: 'DE', currency: 'EUR' })
  })

  it('refuses a bad zone with its own text and the zone it is in', async () => {
    const empty = await put({ zones: [EU, { ...EU, countries: [] }] })
    expect(empty.status).toBe(400)
    expect(await empty.json()).toEqual({ error: 'Add at least one country.', zone: 1 })
    const odd = await put({ zones: [{ ...EU, id: 'not-a-uuid' }] })
    expect(await odd.json()).toEqual({ error: "Check the zone's fields and try again.", zone: 0 })
    const days = await put({ zones: [{ ...EU, transitDaysMin: 6 }] })
    expect(await days.json()).toEqual({ error: "The longest transit can't be shorter than the shortest.", zone: 0 })
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('saves the list in its order: deletes only the loaded zones it leaves out, upserts each at its position', async () => {
    const id = ID
    h.stored = [id, OTHER]
    vi.mocked(loadShippingZones).mockResolvedValue([{ id }] as never)
    const res = await put({
      zones: [{ ...EU, id }, { ...EU, name: 'World', countries: ['*'], weightBands: [], baseRate: 29.9, transitDaysMin: null, transitDaysMax: null }],
      loadedIds: [id, OTHER],
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ zones: [{ id }] })
    const [lock, read, del, first, second] = h.client.query.mock.calls
    expect(lock[0]).toMatch(/LOCK TABLE shipping_zones/)
    expect(read[0]).toMatch(/^SELECT id/)
    expect(del[0]).toMatch(/DELETE FROM shipping_zones WHERE id = ANY/)
    expect(del[1]).toEqual([[OTHER]])
    expect(first[0]).toMatch(/ON CONFLICT \(id\) DO UPDATE/)
    expect(first[1]).toEqual([id, 'EU', ['FR', 'AT'], [], 0, 0, JSON.stringify([{ upToKg: 0.5, price: 9.9 }, { upToKg: 2, price: 14.9 }]), null, 2, 5, true])
    expect(second[1]).toEqual([null, 'World', ['*'], [], 1, 29.9, '[]', null, null, null, true])
  })

  it('refuses an empty price or a half-filled band, and saves a typed 0 as free', async () => {
    const flat = { ...EU, weightBands: [] }
    expect(await (await put({ zones: [{ ...flat, baseRate: null }] })).json()).toEqual({ error: 'Enter a price of 0 or more.', zone: 0 })
    expect(await (await put({ zones: [EU, { ...EU, baseRate: null, weightBands: [{ upToKg: null, price: 9.9 }] }] })).json()).toEqual({
      error: 'Enter a weight above 0.',
      zone: 1,
    })
    expect(await (await put({ zones: [{ ...EU, baseRate: null, weightBands: [{ upToKg: 1, price: 9.9 }, { upToKg: 5, price: null }] }] })).json()).toEqual({
      error: 'Enter a price of 0 or more.',
      zone: 0,
    })
    expect(withTransaction).not.toHaveBeenCalled()

    expect((await put({ zones: [{ ...flat, baseRate: 0 }, { ...EU, baseRate: null }] })).status).toBe(200)
    const upserts = h.client.query.mock.calls.filter(c => /ON CONFLICT/.test(String(c[0])))
    expect(upserts.map(c => c[1][5])).toEqual([0, 0])
  })

  it('deletes every loaded zone when the list is empty', async () => {
    h.stored = [ID, OTHER]
    expect((await put({ zones: [], loadedIds: [ID, OTHER] })).status).toBe(200)
    expect(h.client.query.mock.calls.slice(2)).toEqual([[expect.stringMatching(/DELETE FROM shipping_zones/), [[ID, OTHER]]]])
  })

  it('answers 409 and changes nothing when someone else saved in between', async () => {
    const written = () => h.client.query.mock.calls.filter(c => !/^(LOCK|SELECT)/.test(String(c[0])))
    // A zone added since the page loaded is never deleted.
    h.stored = [ID, OTHER]
    const added = await put({ zones: [{ ...EU, id: ID }], loadedIds: [ID] })
    expect(added.status).toBe(409)
    expect(await added.json()).toEqual({ error: 'Someone else changed the zones. Reload the page and try again.' })
    // Nor is a zone deleted since brought back.
    h.stored = [OTHER]
    expect((await put({ zones: [{ ...EU, id: ID }, { ...EU, id: OTHER }], loadedIds: [ID, OTHER] })).status).toBe(409)
    // A page from before this release sends no ids.
    expect((await put({ zones: [{ ...EU, id: OTHER }] })).status).toBe(409)
    expect(written()).toEqual([])
    expect(loadShippingZones).not.toHaveBeenCalled()
  })

  it('answers 500 with its own text when the save fails', async () => {
    h.client.query.mockRejectedValueOnce(new Error('db down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await put({ zones: [EU] })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "The zones couldn't be saved. Try again." })
    expect(loadShippingZones).not.toHaveBeenCalled()
  })
})
