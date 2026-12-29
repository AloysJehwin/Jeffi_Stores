// @vitest-environment node
//
// DB-backed (jeffi_test): the list of shops from the open map on real tables. Only the map's answer is made up.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import { area, shop, town } from '../../tests/lib/outreach/shops/map-fixture'

const h = vi.hoisted(() => ({ ask: vi.fn() }))
vi.mock('@controller/lib/outreach/shops/open-map', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/shops/open-map')>()), askMap: h.ask }))

describe.skipIf(!API_DB_ENABLED)('shops from the open map (real DB)', () => {
  let cp: any
  let store: typeof import('@controller/lib/outreach/shops/store')
  let regions: typeof import('@controller/lib/outreach/shops/regions')
  const tag = crypto.randomBytes(3).toString('hex')
  const ACTOR = `apitest-${tag}`
  const phone = (n: number) => `+9199${String((parseInt(tag, 16) + n) % 1e8).padStart(8, '0')}`
  const tn = () => regions.regionOf('IN-TN')!
  const answer = (...elements: unknown[]) => h.ask.mockResolvedValue({ elements: [area(), ...elements], cut: false })
  const find = (withoutWebsite = false) => store.findShops({ region: tn(), trades: ['clothes', 'books'], withoutWebsite, actor: ACTOR })
  const mine = async () => (await cp.query(`SELECT * FROM outreach_shops WHERE found_by = $1 ORDER BY name`, [ACTOR])).rows

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    store = await import('@controller/lib/outreach/shops/store')
    regions = await import('@controller/lib/outreach/shops/regions')
  })
  const clear = async () => {
    await cp.query(`DELETE FROM outreach_shops WHERE found_by = $1`, [ACTOR])
    await cp.query(`DELETE FROM outreach_events WHERE actor = $1`, [ACTOR])
    await cp.query(`DELETE FROM outreach_suppressions WHERE source = $1`, [ACTOR])
    await cp.query(`DELETE FROM outreach_contacts WHERE source = $1`, [ACTOR])
  }
  beforeEach(clear)
  afterAll(async () => {
    await clear()
    await endPool()
  })

  it('puts shops on the list, brings them up to date and never queues a contact', async () => {
    const contacts = async () => (await cp.query(`SELECT count(*)::int AS n FROM outreach_contacts`)).rows[0].n
    const before = await contacts()
    const a = shop({ name: `Apitest Sarees ${tag}`, phone: phone(1) })
    const b = shop({ name: `Apitest Books ${tag}`, shop: 'books', phone: phone(2), website: `https://books-${tag}.example` })
    answer(town('Madhuranagar', 11.02, 77.01), a, b)
    expect(await find()).toEqual({ found: 2, added: 2, updated: 0, left: { chain: 0, unfit: 0, website: 0, noWay: 0, repeat: 0, known: 0 }, cut: false })

    a.tags!.name = `Apitest Silks ${tag}`
    a.tags!.opening_hours = 'Mo-Sa 10:00-20:00'
    expect(await find()).toMatchObject({ found: 2, added: 0, updated: 2 })
    const rows = await mine()
    expect(rows.map((r: any) => r.hours)).toEqual([null, 'Mo-Sa 10:00-20:00'])
    expect((await store.listShops({ q: `Silks ${tag}` })).rows[0].hours).toBe('Mo-Sa 10:00-20:00')
    expect(rows.map((r: any) => [r.name, r.trade, r.country, r.region, r.city, r.language, r.way, r.status])).toEqual([
      [`Apitest Books ${tag}`, 'books', 'IN', 'IN-TN', 'Madhuranagar', 'ta', 'call', 'found'],
      [`Apitest Silks ${tag}`, 'clothes', 'IN', 'IN-TN', 'Madhuranagar', 'ta', 'call', 'found'],
    ])
    expect(await contacts()).toBe(before)
  })

  it('keeps out who said no, who is a contact and who is listed under another entry', async () => {
    await cp.query(`INSERT INTO outreach_suppressions (phone, source) VALUES ($1, $2)`, [phone(1), ACTOR])
    await cp.query(`INSERT INTO outreach_contacts (program, phone, business_name, status, source) VALUES ('showcase-offer', $1, 'Apitest', 'new', $2)`, [phone(2), ACTOR])
    answer(shop({ phone: phone(3) }))
    await find()
    answer(shop({ phone: phone(1) }), shop({ phone: phone(2) }), shop({ phone: phone(3) }), shop({ phone: phone(4) }))
    expect(await find()).toMatchObject({ found: 4, added: 1, updated: 0, left: { known: 3 } })
  })

  it('a dropped shop is not found again, and can be put back', async () => {
    const a = shop({ name: `Apitest ${tag}`, phone: phone(1) })
    answer(a)
    await find()
    const [{ id }] = await mine()
    expect(await store.setShopStatus([id], 'dropped', ACTOR)).toBe(1)
    expect(await find()).toMatchObject({ added: 0, updated: 0 })
    expect((await store.listShops({ q: tag })).total).toBe(0)
    expect((await store.listShops({ q: tag, status: 'dropped' })).total).toBe(1)
    expect(await store.setShopStatus([id], 'found', ACTOR)).toBe(1)
    expect((await store.listShops({ q: tag })).rows[0]).toMatchObject({ id, status: 'found', phone: phone(1), listedAt: '2026-05-01T10:00:00.000Z' })
  })

  it('filters and pages the list, shops without a site first', async () => {
    answer(
      shop({ name: `Apitest A ${tag}`, phone: phone(1), website: `https://a-${tag}.example` }),
      shop({ name: `Apitest B ${tag}`, phone: phone(2) }),
      shop({ name: `Apitest C ${tag}`, shop: 'books', phone: phone(3) })
    )
    await find()
    const names = async (f: object) => (await store.listShops({ q: tag, ...f })).rows.map(r => r.name.split(' ')[1])
    expect((await names({})).at(-1)).toBe('A')
    expect(await names({ website: 'yes' })).toEqual(['A'])
    expect((await names({ website: 'no' })).sort()).toEqual(['B', 'C'])
    expect(await names({ trade: ['books'], country: ['IN'], region: ['IN-TN'], way: ['call'] })).toEqual(['C'])
    expect((await names({ trade: ['books', 'clothes'], country: ['US', 'IN'], region: ['IN-KL', 'IN-TN'] })).sort()).toEqual(['A', 'B', 'C'])
    expect(await names({ country: ['US'] })).toEqual([])
    expect(await names({ trade: [], website: 'yes' })).toEqual(['A'])
    expect(await store.shopRegions()).toContain('IN-TN')
    expect(await store.listShops({ q: tag, page: 2, pageSize: 2 })).toMatchObject({ total: 3, page: 2, pageSize: 2, rows: [{ name: `Apitest A ${tag}` }] })
    expect((await store.listShops({ q: '100%_' })).total).toBe(0)
  })

  it('cleans up: old finds go, a dropped one keeps only its reference', async () => {
    answer(shop({ name: 'Apitest old', phone: phone(1) }), shop({ name: 'Apitest no', phone: phone(2), opening_hours: '24/7' }), shop({ name: 'Apitest new', phone: phone(3) }))
    await find()
    const id = Object.fromEntries((await mine()).map((r: any) => [r.name.split(' ')[1], r.id]))
    await store.setShopStatus([id.no], 'dropped', ACTOR)
    await cp.query(`UPDATE outreach_shops SET updated_at = now() - interval '181 days' WHERE id = $1`, [id.old])
    await cp.query(`UPDATE outreach_shops SET updated_at = now() - interval '31 days' WHERE id = $1`, [id.no])
    const swept = await store.sweepShops()
    expect(swept.deleted).toBeGreaterThanOrEqual(1)
    expect(swept.cleared).toBeGreaterThanOrEqual(1)
    const rows = await mine()
    expect(rows.map((r: any) => [r.name, r.phone, r.hours, r.status])).toEqual([['', null, null, 'dropped'], ['Apitest new', phone(3), null, 'found']])
    expect(rows[0].source_ref).toMatch(/^node\/\d+$/)
    expect(await store.setShopStatus([id.no], 'found', ACTOR)).toBe(0)
  })

  it('stops at the hourly share of the map server', async () => {
    const { SHOP_SEARCHES_PER_HOUR } = await import('@controller/lib/outreach/shops/model')
    await cp.query(`INSERT INTO outreach_events (kind, actor) SELECT 'shop_search', $1 FROM generate_series(1, $2::int)`, [ACTOR, SHOP_SEARCHES_PER_HOUR])
    h.ask.mockClear()
    await expect(find()).rejects.toMatchObject({ code: 'tooMany', status: 429 })
    expect(h.ask).not.toHaveBeenCalled()
  })
})
