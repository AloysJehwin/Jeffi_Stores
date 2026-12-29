import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const scopes = vi.hoisted(() => ({ hasScope: vi.fn(), isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => scopes)
const gate = vi.hoisted(() => ({ controllerHostRefusal: vi.fn(), controllerSessionOf: vi.fn() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
const lib = vi.hoisted(() => ({ countrySets: vi.fn(), storesPerSet: vi.fn(), saveDraft: vi.fn(), PRICED_COUNTRIES: ['US', 'DE'] }))
vi.mock('@controller/lib/region/country-prices', () => lib)
vi.mock('@controller/lib/region/intl-billing', () => ({ intlBillingEnabled: async () => false }))
const book = vi.hoisted(() => ({ planPricesFor: vi.fn() }))
vi.mock('@controller/lib/region/plan-prices', () => book)
const settings = vi.hoisted(() => ({ billedCurrencies: vi.fn(async () => ['INR']), exportLuts: vi.fn(async (): Promise<Record<string, string>> => ({})), lutYearNow: () => '2026-27' }))
vi.mock('@controller/lib/region/billing-settings', () => settings)
const owners = vi.hoisted(() => ({ isOwnerEmail: vi.fn((e: string | null) => e === 'founder@example.test') }))
vi.mock('@/lib/controller-auth/users', () => owners)

import { BILLED_CURRENCIES, PROPOSED_SETS, SHOWCASE_ITEMS } from '@jeffi/pricing'
import { GET, PUT } from '@controller/app/api/(admin)/admin/ecom/country-prices/route'

const url = 'http://localhost/api/admin/ecom/country-prices'
const put = (body: unknown) => PUT(new NextRequest(url, { method: 'PUT', body: JSON.stringify(body) }))
const draft = { country: 'US', currency: 'USD', rate: 0.0107, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole', planPrices: { grow: { small: 39 } }, note: null, updatedAt: null }

beforeEach(() => {
  vi.clearAllMocks()
  gate.controllerHostRefusal.mockResolvedValue(null)
  gate.controllerSessionOf.mockResolvedValue({ userId: 'u-1', email: 'ops@example.test' })
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', email: 'admin@example.test', role: 'controller', scopes: [] })
  scopes.hasScope.mockReturnValue(true)
  scopes.isPlatformAdmin.mockReturnValue(true)
  lib.countrySets.mockResolvedValue([{ id: 's1', country: 'US' }])
  lib.storesPerSet.mockResolvedValue({ s1: 2 })
  lib.saveDraft.mockResolvedValue({ ok: true, set: { id: 's2' } })
  book.planPricesFor.mockResolvedValue({
    plans: [{ slug: 'grow', name: 'Grow', sizes: [{ size: 'small', month: { net: 2607.58, tax: 469.37, total: 3076.95 } }] }],
    addons: [{ id: 'showcase_site', month: { net: 169.49, tax: 30.51, total: 200 } }],
    units: [{ id: 'showcase_picture', amount: 25 }],
  })
})

describe('GET /api/admin/ecom/country-prices', () => {
  it("gives the versions, the stores on each, India's totals, the providers and the switch", async () => {
    const res = await GET(new NextRequest(url))
    expect(res.status).toBe(200)
    const view = await res.json()
    expect(view).toMatchObject({ enabled: false, billed: BILLED_CURRENCIES, canDecide: false, lut: null, luts: {}, lutYear: '2026-27', countries: ['US', 'DE'], sets: [{ id: 's1' }], stores: { s1: 2 } })
    expect(view.proposal.sets).toHaveLength(PROPOSED_SETS.length)
    expect(view.plans).toEqual([{ slug: 'grow', name: 'Grow', sizes: [{ size: 'small', monthInr: 3076.95 }] }])
    expect(view.items.map((i: { id: string }) => i.id)).toEqual([...SHOWCASE_ITEMS])
    expect(view.items).toContainEqual({ id: 'showcase_site', inr: 200, monthly: true })
    expect(view.items).toContainEqual({ id: 'showcase_picture', inr: 25, monthly: false })
    expect(view.items).toContainEqual({ id: 'studio_change', inr: 20, monthly: false })
    expect(book.planPricesFor).toHaveBeenCalledWith('IN', { fresh: true })
    expect(scopes.hasScope).toHaveBeenCalledWith('controller', [], 'ecom_billing:read')
  })

  it('tells the founder they decide the currencies and the LUT of each year', async () => {
    gate.controllerSessionOf.mockResolvedValueOnce({ userId: 'u-0', email: 'founder@example.test' })
    settings.billedCurrencies.mockResolvedValueOnce(['INR', 'USD'])
    settings.exportLuts.mockResolvedValueOnce({ '2025-26': 'AD330425000999X', '2026-27': 'AD330426000123X' })
    expect(await (await GET(new NextRequest(url))).json()).toMatchObject({
      canDecide: true, billed: ['INR', 'USD'], lut: { number: 'AD330426000123X', year: '2026-27' }, luts: { '2025-26': 'AD330425000999X', '2026-27': 'AD330426000123X' },
    })
  })

  it('refuses anyone but platform staff with billing', async () => {
    scopes.isPlatformAdmin.mockReturnValueOnce(false)
    expect((await GET(new NextRequest(url))).status).toBe(403)
    scopes.hasScope.mockReturnValueOnce(false)
    expect((await GET(new NextRequest(url))).status).toBe(403)
    auth.authenticateAdmin.mockResolvedValueOnce(null)
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect(lib.countrySets).not.toHaveBeenCalled()
  })
})

describe('PUT /api/admin/ecom/country-prices', () => {
  it('saves the draft as the signed-in member, with billing write', async () => {
    const res = await put(draft)
    expect(res.status).toBe(200)
    expect(lib.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ country: 'US', factor: 1, planPrices: { grow: { small: 39 } } }), { id: 'u-1', email: 'ops@example.test' })
    await put({ ...draft, itemPrices: { showcase_site: 3, studio_change: 0.25 } })
    expect(lib.saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ itemPrices: { showcase_site: 3, studio_change: 0.25 } }), expect.anything())
    expect(scopes.hasScope).toHaveBeenCalledWith('controller', [], 'ecom_billing:write')
  })

  it('400s a malformed draft or one the rules refuse, and stops at a step-up', async () => {
    expect((await put({ ...draft, rounding: 'tens' })).status).toBe(400)
    expect((await put({ ...draft, factor: 7 })).status).toBe(400)
    expect((await put({ ...draft, itemPrices: { showcase_site: -3 } })).status).toBe(400)
    expect(lib.saveDraft).not.toHaveBeenCalled()
    lib.saveDraft.mockResolvedValueOnce({ ok: false, error: 'rateAsOf' })
    const res = await put(draft)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ ok: false, error: 'rateAsOf' })
    gate.controllerHostRefusal.mockResolvedValueOnce(new Response(null, { status: 403 }))
    expect((await put(draft)).status).toBe(403)
  })

  it('names the draft it started from, and 409s when that draft was saved meanwhile', async () => {
    const seen = '2026-12-29T08:00:00.000Z'
    expect((await put({ ...draft, updatedAt: seen })).status).toBe(200)
    expect(lib.saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ updatedAt: seen }), expect.anything())
    // JSON leaves an undefined field out: a body without the draft it started from.
    expect((await put({ ...draft, updatedAt: undefined })).status).toBe(400)
    expect((await put({ ...draft, updatedAt: 'yesterday' })).status).toBe(400)
    lib.saveDraft.mockResolvedValueOnce({ ok: false, error: 'changed' })
    const res = await put({ ...draft, updatedAt: seen })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ ok: false, error: 'changed' })
    expect(lib.saveDraft).toHaveBeenCalledTimes(2)
  })
})
