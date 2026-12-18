import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const { lib, tenant } = vi.hoisted(() => ({
  lib: { getEnrichment: vi.fn(), setEnrichment: vi.fn(), enrichmentQuote: vi.fn() },
  tenant: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: tenant }))
vi.mock('@/lib/ai/enrichment', () => lib)

import { GET, PUT } from '@admin/app/api/(admin)/admin/settings/ai-enrichment/route'
import { requireAdminScope } from '@/lib/auth/jwt'

const URL_ = 'http://localhost/api/admin/settings/ai-enrichment'
const put = (body: unknown) => PUT(new NextRequest(URL_, { method: 'PUT', body: JSON.stringify(body) }))
const QUOTE = { perCallInr: 0.42, basis: 'call', recentAvgInr: null, recentCalls: 0 }
const OFF = { enabled: false, priceAckInr: null, changedBy: null, changedAt: null }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', email: 'owner@shop.in', role: 'admin', scopes: [] } as never)
  tenant.mockResolvedValue('store-1')
  lib.getEnrichment.mockResolvedValue(OFF)
  lib.enrichmentQuote.mockResolvedValue(QUOTE)
})

describe('GET /api/admin/settings/ai-enrichment', () => {
  it('returns the guard response without credentials:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(new NextRequest(URL_))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'credentials:read')
  })

  it("returns the store's switch and the price quote", async () => {
    expect(await (await GET(new NextRequest(URL_))).json()).toEqual({ ...OFF, quote: QUOTE })
    expect(lib.getEnrichment).toHaveBeenCalledWith('store-1')
  })

  it('403s when no store can be resolved', async () => {
    tenant.mockRejectedValue(new Error('no tenant'))
    expect((await GET(new NextRequest(URL_))).status).toBe(403)
  })
})

describe('PUT /api/admin/settings/ai-enrichment', () => {
  it('needs credentials:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await put({ enabled: false })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'credentials:write')
    expect(lib.setEnrichment).not.toHaveBeenCalled()
  })

  it('400s a body without a boolean enabled', async () => {
    expect((await put({ enabled: 'yes' })).status).toBe(400)
    expect(lib.setEnrichment).not.toHaveBeenCalled()
  })

  it('turns off at once, with no price check', async () => {
    expect((await put({ enabled: false })).status).toBe(200)
    expect(lib.setEnrichment).toHaveBeenCalledWith('store-1', false, 'owner@shop.in', null)
    expect(lib.enrichmentQuote).not.toHaveBeenCalled()
  })

  it('refuses to turn on without the price the admin was shown', async () => {
    const res = await put({ enabled: true })
    expect(res.status).toBe(409)
    expect((await res.json()).quote).toEqual(QUOTE)
    expect(lib.setEnrichment).not.toHaveBeenCalled()
  })

  it('answers 409 with the new quote when the price moved', async () => {
    const res = await put({ enabled: true, confirmPerCallInr: 0.3 })
    expect(res.status).toBe(409)
    expect((await res.json()).quote.perCallInr).toBe(0.42)
    expect(lib.setEnrichment).not.toHaveBeenCalled()
  })

  it('turns on with the acknowledged price', async () => {
    lib.getEnrichment.mockResolvedValue({ ...OFF, enabled: true, priceAckInr: 0.42 })
    const res = await put({ enabled: true, confirmPerCallInr: 0.42 })
    expect(res.status).toBe(200)
    expect(lib.setEnrichment).toHaveBeenCalledWith('store-1', true, 'owner@shop.in', 0.42)
    expect((await res.json()).enabled).toBe(true)
  })
})
