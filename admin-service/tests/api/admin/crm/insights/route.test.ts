import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/crm-insights', () => ({
  getCrmInsights: vi.fn(),
}))

const region = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: vi.fn(async () => region.current ?? INDIA_REGION) }
})

import { GET } from '@admin/app/api/(admin)/admin/crm/insights/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getCrmInsights } from '@/lib/shared/crm-insights'
import { defaultsForCountry } from '@/lib/region/store-region'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockInsights = vi.mocked(getCrmInsights)

const adminPayload = { adminId: 'admin-1', username: 'testadmin', role: 'super_admin', scopes: ['crm'] }

function makeRequest(searchParams: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/admin/crm/insights')
  for (const [k, v] of Object.entries(searchParams)) url.searchParams.set(k, v)
  return new NextRequest(url.toString(), { method: 'GET', headers: { cookie: 'admin_sid=valid' } })
}

describe('GET /api/admin/crm/insights', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    region.current = null
    mockInsights.mockResolvedValue({ range: '30d', segment: 'all' } as any)
  })

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeRequest())
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope is insufficient', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(false)
    const res = await GET(makeRequest())
    expect(res.status).toBe(403)
  })

  it('returns 200 with insights JSON', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    const res = await GET(makeRequest({ range: '90d', segment: 'vip' }))
    expect(res.status).toBe(200)
    expect(mockInsights).toHaveBeenCalledWith({ range: '90d', segment: 'vip' })
  })

  it('falls back to defaults on invalid params', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    const res = await GET(makeRequest({ range: 'decade', segment: 'bogus' }))
    expect(res.status).toBe(200)
    expect(mockInsights).toHaveBeenCalledWith({ range: '30d', segment: 'all' })
  })

  it('defaults when params are absent', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    await GET(makeRequest())
    expect(mockInsights).toHaveBeenCalledWith({ range: '30d', segment: 'all' })
  })

  describe('lifetime value bands', () => {
    const bands = ['Under Rs 1k', 'Rs 1k to 5k', 'Rs 5k to 25k', 'Rs 25k to 1L', 'Rs 1L and above'].map((label, i) => ({ label, count: i + 1 }))
    const withBands = () => mockInsights.mockResolvedValue({ range: '30d', segment: 'all', economics: { buckets: bands, totalValue: 1, topDecileValue: 1 } } as any)

    beforeEach(() => {
      mockAuth.mockResolvedValue(adminPayload)
      mockHasScope.mockReturnValue(true)
    })

    it('keeps the Indian labels for a store in India', async () => {
      withBands()
      const body = await (await GET(makeRequest())).json()
      expect(body.economics.buckets).toEqual(bands)
    })

    it('names a German store\'s bands in euros and keeps the counts', async () => {
      withBands()
      region.current = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
      const body = await (await GET(makeRequest())).json()
      expect(body.economics.buckets.map((b: { label: string }) => b.label)).toEqual(['Under €1K', '€1K to €5K', '€5K to €25K', '€25K to €100K', '€100K and above'])
      expect(body.economics.buckets.map((b: { count: number }) => b.count)).toEqual([1, 2, 3, 4, 5])
    })
  })
})
