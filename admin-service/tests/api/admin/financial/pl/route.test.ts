import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const mockAuth = vi.fn()
const mockHasScope = vi.fn()
const mockGetPL = vi.fn()

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: mockAuth }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: mockHasScope }))
vi.mock('@/lib/payments/financial', () => ({ getPLReport: mockGetPL }))
const store = vi.hoisted(() => ({ region: undefined as unknown }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => store.region ?? INDIA_REGION }
})

import { defaultsForCountry } from '@/lib/region/store-region'

const ADMIN = { adminId: 'a1', role: 'super_admin', scopes: [] }

function makeReq(search = '') {
  return new NextRequest('http://localhost/api/admin/financial/pl' + search)
}

beforeEach(() => {
  vi.clearAllMocks()
  store.region = undefined
  mockAuth.mockResolvedValue(ADMIN)
  mockHasScope.mockReturnValue(true)
  mockGetPL.mockResolvedValue({ revenue: 100, expenses: 50 })
})

describe('GET /api/admin/financial/pl', () => {
  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const { GET } = await import('@admin/app/api/(admin)/admin/financial/pl/route')
    expect((await GET(makeReq())).status).toBe(401)
  })

  it('returns 403 when scope missing', async () => {
    mockHasScope.mockReturnValue(false)
    const { GET } = await import('@admin/app/api/(admin)/admin/financial/pl/route')
    expect((await GET(makeReq())).status).toBe(403)
  })

  it('returns 200 with default FY dates', async () => {
    const { GET } = await import('@admin/app/api/(admin)/admin/financial/pl/route')
    expect((await GET(makeReq())).status).toBe(200)
  })

  it('uses from/to query params when provided', async () => {
    const { GET } = await import('@admin/app/api/(admin)/admin/financial/pl/route')
    expect((await GET(makeReq('?from=2026-01-01&to=2026-03-31'))).status).toBe(200)
  })

  it("opens on the store's own financial year, on its own clock abroad", async () => {
    const { GET } = await import('@admin/app/api/(admin)/admin/financial/pl/route')
    // Christmas Eve in Berlin, already the 25th in India.
    vi.useFakeTimers({ now: new Date('2026-12-24T20:00:00Z'), toFake: ['Date'] })
    try {
      expect((await (await GET(makeReq())).json()).range).toEqual({ from: '2026-04-01', to: '2026-12-25' })
      expect(mockGetPL.mock.calls).toEqual([['2026-04-01', '2026-12-25'], ['2025-07-06', '2026-03-31']])
      mockGetPL.mockClear()
      store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
      expect((await (await GET(makeReq())).json()).range).toEqual({ from: '2026-01-01', to: '2026-12-24' })
      // Every report keeps the store's days; abroad it has no GST.
      expect(mockGetPL.mock.calls).toEqual([['2026-01-01', '2026-12-24', { gst: false }], ['2025-01-08', '2025-12-31', { gst: false }]])
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns 500 on getPLReport error', async () => {
    mockGetPL.mockRejectedValue(new Error('db fail'))
    const { GET } = await import('@admin/app/api/(admin)/admin/financial/pl/route')
    expect((await GET(makeReq())).status).toBe(500)
  })
})
