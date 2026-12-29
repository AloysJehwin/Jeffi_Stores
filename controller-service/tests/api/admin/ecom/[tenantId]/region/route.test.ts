import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const region = vi.hoisted(() => ({ regionStatus: vi.fn(), setStoreRegion: vi.fn(), resyncStoreRegion: vi.fn() }))
vi.mock('@controller/lib/region/set-store-region', () => region)

import { GET, PUT } from '@controller/app/api/(admin)/admin/ecom/[tenantId]/region/route'

const ctx = { params: Promise.resolve({ tenantId: 't-1' }) }
const url = 'http://localhost/api/admin/ecom/t-1/region'
const get = () => GET(new NextRequest(url), ctx)
const put = (body: unknown) => PUT(new NextRequest(url, { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx)
const DE = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

beforeEach(() => {
  vi.clearAllMocks()
  auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-1', role: 'administrator', scopes: [], controller: { userId: 'u-1', email: 'ops@example.com' } })
  region.regionStatus.mockResolvedValue({ region: DE, provisioned: true, flagship: false, lockedBy: [] })
  region.setStoreRegion.mockResolvedValue({ ok: true, region: DE, provisioned: true })
  region.resyncStoreRegion.mockResolvedValue({ ok: true, region: DE, provisioned: true })
})

describe('GET /api/admin/ecom/[tenantId]/region', () => {
  it('401s / 403s without a platform administrator', async () => {
    auth.authenticateAdmin.mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-2', role: 'super_admin', scopes: ['ecom_customers:write'] })
    expect((await get()).status).toBe(403)
    expect(region.regionStatus).not.toHaveBeenCalled()
  })

  it('returns the region and its lock, or 404s an unknown store', async () => {
    expect(await (await get()).json()).toEqual({ region: DE, provisioned: true, flagship: false, lockedBy: [] })
    expect(region.regionStatus).toHaveBeenCalledWith('t-1')
    region.regionStatus.mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })
})

describe('PUT /api/admin/ecom/[tenantId]/region', () => {
  it('401s / 403s without a platform administrator', async () => {
    auth.authenticateAdmin.mockResolvedValue(null)
    expect((await put({ action: 'resync' })).status).toBe(401)
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-2', role: 'super_admin', scopes: ['ecom_customers:write'] })
    expect((await put({ action: 'resync' })).status).toBe(403)
    expect(region.resyncStoreRegion).not.toHaveBeenCalled()
  })

  it.each([[{}], [{ region: { country: 'Germany' } }], [{ region: { fyStartMonth: 13 } }], [{ region: {}, action: 'resync' }], ['not json']])(
    '400s a bad body %#',
    async body => {
      const res = await put(body)
      expect(res.status).toBe(400)
      expect((await res.json()).code).toBe('invalid')
      expect(region.setStoreRegion).not.toHaveBeenCalled()
    }
  )

  it('saves a region change with the controller member as the actor', async () => {
    const res = await put({ region: { country: 'DE', currency: 'EUR' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, region: DE, provisioned: true })
    const [tenantId, patch, actor] = region.setStoreRegion.mock.calls[0]
    expect([tenantId, patch]).toEqual(['t-1', { country: 'DE', currency: 'EUR' }])
    expect(actor).toMatchObject({ id: 'u-1', email: 'ops@example.com' })
  })

  it('resyncs the store settings', async () => {
    expect((await put({ action: 'resync' })).status).toBe(200)
    expect(region.resyncStoreRegion).toHaveBeenCalledWith('t-1', expect.objectContaining({ id: 'u-1' }))
    expect(region.setStoreRegion).not.toHaveBeenCalled()
  })

  it('409s a currency change after the first sale, naming the tables', async () => {
    region.setStoreRegion.mockResolvedValue({ ok: false, status: 409, code: 'locked', tables: ['orders'] })
    const res = await put({ region: { currency: 'USD' } })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'locked', tables: ['orders'] })
  })

  it("409s a country change while the workspace's billing holds it, saying what holds it", async () => {
    region.setStoreRegion.mockResolvedValue({ ok: false, status: 409, code: 'billing', reason: 'wallet' })
    const held = await put({ region: { country: 'FR' } })
    expect(held.status).toBe(409)
    expect(await held.json()).toMatchObject({ code: 'billing', reason: 'wallet', error: expect.stringContaining('wallet holds money') })
    region.setStoreRegion.mockResolvedValue({ ok: false, status: 409, code: 'billing', reason: 'subscription' })
    expect(await (await put({ region: { country: 'FR' } })).json()).toMatchObject({ reason: 'subscription', error: expect.stringContaining('running subscription') })
  })

  it('passes a refused field and an unknown store through', async () => {
    region.setStoreRegion.mockResolvedValue({ ok: false, status: 400, code: 'invalid', field: 'timeZone' })
    const bad = await put({ region: { timeZone: 'Mars/Base' } })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ code: 'invalid', field: 'timeZone' })
    region.resyncStoreRegion.mockResolvedValue({ ok: false, status: 404, code: 'not_found' })
    expect((await put({ action: 'resync' })).status).toBe(404)
  })

  it('500s when the store database fails', async () => {
    region.setStoreRegion.mockRejectedValue(new Error('connect ETIMEDOUT'))
    const res = await put({ region: { timeZone: 'Europe/Berlin' } })
    expect(res.status).toBe(500)
    expect((await res.json()).code).toBe('failed')
  })
})
