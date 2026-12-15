import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/social/owner', () => ({ socialOwner: vi.fn() }))
vi.mock('@/lib/meta-ads/promotions', () => ({ listPromotions: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/social-posts/promotions/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { socialOwner } from '@/lib/social/owner'
import { listPromotions } from '@/lib/meta-ads/promotions'

const req = () => new NextRequest('http://localhost/api/admin/social-posts/promotions')
const row = { id: 'r1', postId: 'p', campaignId: 'c1', spend: 40, impressions: 9, reach: 8, clicks: 2, results: 5, resultType: 'engagements', metricsAt: 'x' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(socialOwner).mockResolvedValue('t1')
  vi.mocked(listPromotions).mockResolvedValue([row] as any)
})

describe('GET /api/admin/social-posts/promotions', () => {
  it('needs social:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:read')
    expect(listPromotions).not.toHaveBeenCalled()
  })

  it('returns metrics to callers who can read Meta Ads', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ role: 'custom', scopes: ['social:read', 'meta_ads:read'] } as any)
    const body = await (await GET(req())).json()
    expect(listPromotions).toHaveBeenCalledWith('t1', undefined, { metrics: true })
    expect(body.promotions[0].spend).toBe(40)
  })

  it('hides spend and results from callers without Meta Ads read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ role: 'custom', scopes: ['social:read'] } as any)
    const body = await (await GET(req())).json()
    expect(listPromotions).toHaveBeenCalledWith('t1', undefined, { metrics: false })
    expect(body.promotions[0]).toMatchObject({ campaignId: 'c1', spend: 0, results: 0, resultType: null })
  })
})
