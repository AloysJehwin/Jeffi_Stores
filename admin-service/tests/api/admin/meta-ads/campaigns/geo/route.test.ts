import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ IntegrationNotConnectedError: class IntegrationNotConnectedError extends Error {} }))
vi.mock('@/lib/meta-ads/campaigns', () => ({ searchGeo: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/meta-ads/campaigns/geo/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { currentTenantPlanGate } from '@/lib/auth/plan-gate'
import { IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { searchGeo } from '@/lib/meta-ads/campaigns'

const ADMIN = { adminId: 'a1', email: 'a@x.in', role: 'administrator', scopes: [] }
const get = (q: string) => GET(new NextRequest(`http://localhost/api/admin/meta-ads/campaigns/geo?q=${encodeURIComponent(q)}`))

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(requireAdminScope).mockResolvedValue(ADMIN as any)
  vi.mocked(currentTenantPlanGate).mockResolvedValue({ allowed: true } as any)
})

describe('GET /api/admin/meta-ads/campaigns/geo', () => {
  it('403 without the meta_ads_campaigns:write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'denied' }, { status: 403 }) as any)
    expect((await get('Kochi')).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'meta_ads_campaigns:write')
    expect(searchGeo).not.toHaveBeenCalled()
  })

  it('returns nothing for a term under two letters', async () => {
    const res = await get('K')
    expect(await res.json()).toEqual({ options: [] })
    expect(searchGeo).not.toHaveBeenCalled()
  })

  it('searches Meta for places', async () => {
    vi.mocked(searchGeo).mockResolvedValue([{ type: 'city', key: '1', name: 'Kochi, Kerala' }] as any)
    const res = await get(' Kochi ')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ options: [{ type: 'city', key: '1', name: 'Kochi, Kerala' }] })
    expect(searchGeo).toHaveBeenCalledWith('Kochi')
  })

  it('409 when Meta Ads is not connected', async () => {
    vi.mocked(searchGeo).mockRejectedValue(new IntegrationNotConnectedError('x', 't1'))
    expect((await get('Kochi')).status).toBe(409)
  })
})
