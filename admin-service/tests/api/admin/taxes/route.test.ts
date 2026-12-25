import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  client: { query: vi.fn() },
  platform: { query: vi.fn() },
  region: null as null | Record<string, unknown>,
  stored: [] as string[],
  tenant: null as string | null,
  forgotten: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ withTransaction: vi.fn(async (fn: (c: unknown) => unknown) => fn(h.client)) }))
vi.mock('@/lib/tax/order-tax', () => ({ loadTaxRates: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ invalidateSiteControlsCache: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: async () => h.tenant }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => h.platform }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => h.region ?? INDIA_REGION, invalidateStoreRegionCache: () => h.forgotten() }
})

import { GET, PUT } from '@admin/app/api/(admin)/admin/taxes/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { withTransaction } from '@/lib/shared/db'
import { loadTaxRates } from '@/lib/tax/order-tax'
import { defaultsForCountry } from '@/lib/region/store-region'

const admin = { adminId: 'a1', username: 'a', role: 'admin', scopes: [] }
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const URL_ = 'http://localhost/api/admin/taxes'
const get = () => GET(new NextRequest(URL_))
const put = (body: unknown) => PUT(new NextRequest(URL_, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const ID = '7b0c5d1e-1d2a-4c55-9a7a-0d5e6f7a8b9c'
const OTHER = '0f6a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b'
const VAT = { name: 'VAT', country: 'de', region: null, taxClass: 'standard', rate: 19, onTop: false, onShipping: true }
const QST = { name: 'QST', country: 'CA', region: 'Québec', taxClass: 'standard', rate: 9.975, onTop: true, onShipping: false }
const written = () => h.client.query.mock.calls.filter(c => !/^(LOCK|SELECT)/.test(String(c[0])))

describe('/api/admin/taxes', () => {
  beforeEach(() => {
    h.region = GERMANY
    h.stored = []
    h.tenant = null
    h.platform.query.mockReset().mockResolvedValue({ rows: [] })
    h.client.query
      .mockReset()
      .mockImplementation(async (sql: string) => ({ rows: /^SELECT id/.test(sql) ? h.stored.map(id => ({ id })) : [] }))
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as never)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(loadTaxRates).mockResolvedValue([])
  })

  it('answers 401 and 403, and 404 to an Indian store', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin as never)
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await put({})).status).toBe(403)
    expect(hasScope).toHaveBeenLastCalledWith('admin', [], 'settings:write')
    expect((await get()).status).toBe(403)
    expect(hasScope).toHaveBeenLastCalledWith('admin', [], 'settings:read')
    vi.mocked(hasScope).mockReturnValue(true)
    h.region = null
    expect((await get()).status).toBe(404)
    expect((await put({ charge: true, pricesIncludeTax: true, rates: [VAT] })).status).toBe(404)
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('reads the switch, how prices are meant and the rates', async () => {
    vi.mocked(loadTaxRates).mockResolvedValue([{ id: ID }] as never)
    expect(await (await get()).json()).toEqual({ country: 'DE', charge: false, pricesIncludeTax: true, rates: [{ id: ID }] })
    h.region = { ...GERMANY, taxRegime: 'simple', pricesIncludeTax: false }
    expect(await (await get()).json()).toMatchObject({ charge: true, pricesIncludeTax: false })
  })

  it('saves the list in its order with the region by its code, the regime and the platform copy', async () => {
    h.stored = [ID, OTHER]
    h.tenant = 'tenant-1'
    const res = await put({ charge: true, pricesIncludeTax: false, rates: [{ ...VAT, id: ID }, QST], loadedIds: [ID, OTHER] })
    expect(res.status).toBe(200)
    expect(h.client.query.mock.calls[0][0]).toMatch(/LOCK TABLE tax_rates/)
    const [gone, first, second, settings] = written()
    expect(gone).toEqual([expect.stringMatching(/DELETE FROM tax_rates WHERE id = ANY/), [[OTHER]]])
    expect(first[1]).toEqual([ID, 'VAT', 'DE', null, null, 'standard', 19, false, true, 0])
    expect(second[1]).toEqual([null, 'QST', 'CA', 'QC', 'Quebec', 'standard', 9.975, true, false, 1])
    expect(settings[1]).toEqual([['tax_regime', 'prices_include_tax'], ['simple', 'false']])
    expect(h.platform.query).toHaveBeenCalledWith(expect.stringMatching(/UPDATE tenants SET tax_regime/), ['tenant-1', 'simple'])
    expect(h.forgotten).toHaveBeenCalled()
  })

  it('stops charging and keeps the rates for later', async () => {
    h.stored = [ID]
    expect((await put({ charge: false, pricesIncludeTax: true, rates: [{ ...VAT, id: ID }], loadedIds: [ID] })).status).toBe(200)
    expect(written().map(c => c[1])).toEqual([expect.arrayContaining([ID, 'VAT']), [['tax_regime', 'prices_include_tax'], ['none', 'true']]])
    expect(h.platform.query).not.toHaveBeenCalled()
  })

  it('refuses a bad rate with its own text and the rate it is in', async () => {
    const answer = async (rates: unknown[], charge = true) => (await put({ charge, pricesIncludeTax: true, rates })).json()
    expect(await answer([])).toEqual({ error: 'Add at least one standard rate before you charge tax.', rate: null })
    expect(await answer([VAT, { ...VAT, taxClass: 'reduced', rate: null }])).toEqual({ error: 'Enter a rate from 0 to 99.999.', rate: 1 })
    expect(await answer([{ ...VAT, name: ' ' }])).toEqual({ error: 'Give the tax a name, such as VAT.', rate: 0 })
    expect(await answer([{ ...VAT, region: 'Atlantis', country: 'US' }])).toEqual({ error: 'Choose the state or province from the list.', rate: 0 })
    expect(await answer([VAT, { ...VAT, name: 'vat', rate: 7 }])).toEqual({ error: 'This rate is in the list twice.', rate: 1 })
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('answers 409 and changes nothing when someone else saved in between, and 500 when the save fails', async () => {
    h.stored = [ID, OTHER]
    const added = await put({ charge: true, pricesIncludeTax: true, rates: [{ ...VAT, id: ID }], loadedIds: [ID] })
    expect(added.status).toBe(409)
    expect(await added.json()).toEqual({ error: 'Someone else changed the rates. Reload the page and try again.' })
    h.stored = []
    expect((await put({ charge: true, pricesIncludeTax: true, rates: [{ ...VAT, id: ID }], loadedIds: [ID] })).status).toBe(409)
    expect(written()).toEqual([])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.client.query.mockRejectedValueOnce(new Error('db down'))
    const failed = await put({ charge: true, pricesIncludeTax: true, rates: [VAT] })
    expect(failed.status).toBe(500)
    expect(await failed.json()).toEqual({ error: "The taxes couldn't be saved. Try again." })
    expect(h.platform.query).not.toHaveBeenCalled()
  })
})
