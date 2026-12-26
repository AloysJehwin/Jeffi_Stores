import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@admin/app/api/(admin)/admin/crm/overview/summary', () => ({ getCrmOverview: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/crm/overview/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getCrmOverview } from '@admin/app/api/(admin)/admin/crm/overview/summary'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { istToday, presetPeriod } from '@admin/app/(admin)/admin/crm/_lib/period'

const mockScope = vi.mocked(requireAdminScope)
const mockOverview = vi.mocked(getCrmOverview)

const req = (qs = '') => new NextRequest(`http://localhost/api/admin/crm/overview${qs}`)

describe('GET /api/admin/crm/overview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockScope.mockResolvedValue({ adminId: 'a1', role: 'super_admin', scopes: [] } as any)
    mockOverview.mockResolvedValue({ current: {} } as any)
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  })

  it('requires crm:read', async () => {
    mockScope.mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req())
    expect(res.status).toBe(403)
    expect(mockScope).toHaveBeenCalledWith(expect.anything(), 'crm:read')
    expect(mockOverview).not.toHaveBeenCalled()
  })

  it('passes a valid period through', async () => {
    const res = await GET(req('?from=2026-09-01&to=2026-09-30'))
    expect(res.status).toBe(200)
    expect(mockOverview).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-09-30' })
  })

  it('defaults to the last 30 days on bad input', async () => {
    await GET(req('?from=2026-13-01&to=x'))
    expect(mockOverview).toHaveBeenCalledWith(presetPeriod('30d', istToday()))
  })

  it('counts the default days on the clock of a store abroad', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-30T20:00:00Z'))
    try {
      vi.mocked(getStoreRegion).mockResolvedValue({ ...defaultsForCountry('DE'), country: 'DE', isIndia: false })
      await GET(req())
      expect(mockOverview).toHaveBeenLastCalledWith(presetPeriod('30d', '2026-09-30'))
      vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
      await GET(req())
      expect(mockOverview).toHaveBeenLastCalledWith(presetPeriod('30d', '2026-10-01'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns 500 when the query fails', async () => {
    mockOverview.mockRejectedValue(new Error('db down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await GET(req())
    expect(res.status).toBe(500)
  })
})
