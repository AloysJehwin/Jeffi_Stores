import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ region: null as null | Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => h.region ?? INDIA_REGION }
})
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/warehouses/warehouses', () => ({ listWarehouses: vi.fn(), createWarehouse: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ recomputeOpenOrders: vi.fn().mockResolvedValue(0) }))

import { GET, POST } from '@admin/app/api/(admin)/admin/warehouses/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listWarehouses, createWarehouse } from '@/lib/warehouses/warehouses'
import { defaultsForCountry } from '@/lib/region/store-region'
import { admin, req } from './_helpers'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
beforeEach(() => {
  h.region = null
})

const auth = vi.mocked(authenticateAdmin)
const has = vi.mocked(hasScope)

describe('GET /api/admin/warehouses', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 without a session', async () => {
    auth.mockResolvedValue(null)
    expect((await GET(req('GET'))).status).toBe(401)
  })
  it('403 without warehouses:read or delhivery:read', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await GET(req('GET'))).status).toBe(403)
  })
  it('accepts delhivery:read alone', async () => {
    auth.mockResolvedValue(admin)
    has.mockImplementation((_r, _s, scope) => scope === 'delhivery:read')
    vi.mocked(listWarehouses).mockResolvedValue([])
    expect((await GET(req('GET'))).status).toBe(200)
  })
  it('lists warehouses, active only on request', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(listWarehouses).mockResolvedValue([{ id: 'w1' }] as never)
    const res = await GET(req('GET', undefined, '?active=1'))
    expect(res.status).toBe(200)
    expect((await res.json()).warehouses).toEqual([{ id: 'w1' }])
    expect(listWarehouses).toHaveBeenCalledWith({ activeOnly: true })
  })
  it('500 on a failure', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(listWarehouses).mockRejectedValue(new Error('db'))
    expect((await GET(req('GET'))).status).toBe(500)
  })
})

describe('POST /api/admin/warehouses', () => {
  beforeEach(() => vi.clearAllMocks())

  it('401 without a session', async () => {
    auth.mockResolvedValue(null)
    expect((await POST(req('POST', { name: 'A' }))).status).toBe(401)
  })
  it('403 without warehouses:write', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(false)
    expect((await POST(req('POST', { name: 'A' }))).status).toBe(403)
  })
  it('400 on a bad pincode', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    const res = await POST(req('POST', { name: 'A', pincode: '12' }))
    expect(res.status).toBe(400)
    expect(createWarehouse).not.toHaveBeenCalled()
  })
  it('400 on a bad phone', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    expect((await POST(req('POST', { name: 'A', phone: '123' }))).status).toBe(400)
  })
  it('creates and returns 201', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(createWarehouse).mockResolvedValue({ ok: true, warehouse: { id: 'w1' } } as never)
    const res = await POST(req('POST', { name: 'Main', pincode: '110001', phone: '9876543210' }))
    expect(res.status).toBe(201)
    expect((await res.json()).warehouse.id).toBe('w1')
  })
  it('passes through a refusal', async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(createWarehouse).mockResolvedValue({ ok: false, error: 'no', status: 409 })
    expect((await POST(req('POST', { name: 'Main' }))).status).toBe(409)
  })
  it("reads the postcode and phone by the store's country", async () => {
    auth.mockResolvedValue(admin)
    has.mockReturnValue(true)
    vi.mocked(createWarehouse).mockResolvedValue({ ok: true, warehouse: { id: 'w2' } } as never)
    h.region = GERMANY
    expect((await POST(req('POST', { name: 'Berlin', pincode: '10115', phone: '+49301234567' }))).status).toBe(201)
    expect(createWarehouse).toHaveBeenCalledWith(expect.objectContaining({ pincode: '10115', phone: '+49301234567' }))
    expect((await POST(req('POST', { name: 'Berlin', pincode: '492001' }))).status).toBe(400)

    vi.mocked(createWarehouse).mockClear()
    h.region = null
    expect((await POST(req('POST', { name: 'Berlin', pincode: '10115' }))).status).toBe(400)
    expect((await POST(req('POST', { name: 'Raipur', phone: '+49301234567' }))).status).toBe(400)
    expect(createWarehouse).not.toHaveBeenCalled()
  })
})
