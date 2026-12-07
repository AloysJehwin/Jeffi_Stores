import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/queries', () => ({ getDashboardAnalytics: vi.fn(), getDashboardPeriod: vi.fn(), getDashboardActivity: vi.fn() }))
vi.mock('@/lib/i18n/content/staff-lists', () => ({ staffDashboardAnalytics: vi.fn(async (a: unknown) => a), staffTopProducts: vi.fn(async (a: unknown) => a) }))

import { GET } from '@admin/app/api/(admin)/admin/dashboard/analytics/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getDashboardAnalytics, getDashboardPeriod, getDashboardActivity } from '@/lib/queries'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockGet = vi.mocked(getDashboardAnalytics)
const mockPeriod = vi.mocked(getDashboardPeriod)
const mockActivity = vi.mocked(getDashboardActivity)

const admin = { adminId: 'a1', username: 'admin', role: 'super_admin', scopes: ['dashboard'] }

function makeReq(range?: string, channel?: string) {
  const url = new URL('http://localhost/api/admin/dashboard/analytics')
  if (range) url.searchParams.set('range', range)
  if (channel) url.searchParams.set('channel', channel)
  return new NextRequest(url.toString())
}

beforeEach(() => {
  vi.clearAllMocks()
  mockPeriod.mockResolvedValue({ range: '30d', funnel: {}, topProducts: [], recentOrders: [] } as any)
  mockActivity.mockResolvedValue({ channel: 'all' } as any)
})

describe('GET /api/admin/dashboard/analytics', () => {
  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeReq('30d'))
    expect(res.status).toBe(401)
  })

  it('returns 403 when dashboard:read scope missing', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(false)
    const res = await GET(makeReq('30d'))
    expect(res.status).toBe(403)
  })

  it('returns analytics for a valid range', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockGet.mockResolvedValue({ range: '7d', rangeLabel: 'Last 7 days' } as any)
    const res = await GET(makeReq('7d'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.analytics.range).toBe('7d')
    expect(mockGet).toHaveBeenCalledWith('7d')
    expect(mockPeriod).toHaveBeenCalledWith('7d')
    expect(mockActivity).toHaveBeenCalledWith({ range: '7d', channel: 'all' })
    expect(body.period).toBeDefined()
    expect(body.activity).toEqual(body.weekActivity)
  })

  it('also loads the weekday bars for a chosen channel', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockGet.mockResolvedValue({ range: '7d' } as any)
    mockActivity.mockImplementation((async (o: { channel: string }) => ({ channel: o.channel })) as any)
    const body = await (await GET(makeReq('7d', 'cod'))).json()
    expect(mockActivity).toHaveBeenCalledWith({ range: '7d', channel: 'cod' })
    expect(body.activity.channel).toBe('all')
    expect(body.weekActivity.channel).toBe('cod')
  })

  it('falls back to 30d for an invalid range', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockGet.mockResolvedValue({ range: '30d' } as any)
    const res = await GET(makeReq('bogus'))
    expect(res.status).toBe(200)
    expect(mockGet).toHaveBeenCalledWith('30d')
  })

  it('defaults to 30d when range param is absent', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(true)
    mockGet.mockResolvedValue({ range: '30d' } as any)
    await GET(makeReq())
    expect(mockGet).toHaveBeenCalledWith('30d')
  })
})

it('returns 500 when getDashboardAnalytics throws', async () => {
  mockAuth.mockResolvedValue(admin as any)
  mockHasScope.mockReturnValue(true)
  mockGet.mockRejectedValue(new Error('db fail'))
  const res = await GET(makeReq())
  expect(res.status).toBe(500)
})
