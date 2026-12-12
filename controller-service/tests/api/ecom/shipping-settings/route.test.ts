import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockOwner, mockTenants, mockLoad, mockSave } = vi.hoisted(() => ({ mockOwner: vi.fn(), mockTenants: vi.fn(), mockLoad: vi.fn(), mockSave: vi.fn() }))

const TID = '11111111-1111-4111-8111-111111111111'

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }) }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: mockOwner }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/tenant-registry', () => ({ getOwnerTenants: mockTenants }))
vi.mock('@controller/lib/ecom/shipping-settings', () => ({
  COURIER_RULES: ['recommended', 'cheapest', 'fastest'],
  ShippingSettingsError: class extends Error {
    constructor(m: string, readonly status: number) {
      super(m)
    }
  },
  loadShippingSettings: mockLoad,
  saveShippingSettings: mockSave,
}))

import { GET as rawGET, PUT as rawPUT } from '@controller/app/api/(ecom)/ecom/shipping-settings/route'

const GET = rawGET as (r: NextRequest) => Promise<Response>
const PUT = rawPUT as (r: NextRequest) => Promise<Response>

const base = 'https://ecom.jeffistores.in/api/ecom/shipping-settings'
const put = (body: unknown) => new NextRequest(base, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('/api/ecom/shipping-settings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockOwner.mockResolvedValue({ id: 'o-1' })
    mockTenants.mockResolvedValue([{ id: TID }])
    mockLoad.mockResolvedValue({ defaultProvider: 'delhivery', courierRule: 'recommended', webhookTokenSet: false, providers: [] })
    mockSave.mockResolvedValue({})
  })

  it('401s signed-out callers, 400s a missing id and 404s a foreign store', async () => {
    mockOwner.mockResolvedValue(null)
    expect((await GET(new NextRequest(`${base}?tenantId=${TID}`))).status).toBe(401)
    mockOwner.mockResolvedValue({ id: 'o-1' })
    expect((await GET(new NextRequest(base))).status).toBe(400)
    mockTenants.mockResolvedValue([])
    expect((await GET(new NextRequest(`${base}?tenantId=${TID}`))).status).toBe(404)
  })

  it('GET returns the settings', async () => {
    const res = await GET(new NextRequest(`${base}?tenantId=${TID}`))
    expect(res.status).toBe(200)
    expect((await res.json()).defaultProvider).toBe('delhivery')
  })

  it('PUT rejects a bad body without saving', async () => {
    expect((await PUT(put({ tenantId: TID, courierRule: 'slowest' }))).status).toBe(400)
    expect(mockSave).not.toHaveBeenCalled()
  })

  it('PUT saves the patch and returns the one-time webhook token', async () => {
    mockSave.mockResolvedValue({ generatedWebhookToken: 'tok' })
    const res = await PUT(put({ tenantId: TID, defaultProvider: 'shiprocket', generateWebhookToken: true }))
    expect(res.status).toBe(200)
    expect(mockSave).toHaveBeenCalledWith(TID, { defaultProvider: 'shiprocket', generateWebhookToken: true })
    expect((await res.json()).generatedWebhookToken).toBe('tok')
  })

  it('PUT passes a refusal from the settings layer through with its status', async () => {
    const { ShippingSettingsError } = await import('@controller/lib/ecom/shipping-settings')
    mockSave.mockRejectedValue(new ShippingSettingsError('Connect it first', 422))
    const res = await PUT(put({ tenantId: TID, defaultProvider: 'shiprocket' }))
    expect(res.status).toBe(422)
  })
})
