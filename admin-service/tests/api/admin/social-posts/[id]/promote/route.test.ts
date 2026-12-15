import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({
  actorOf: () => ({ adminId: 'a1', email: null }),
  channelError: (e: any) => NextResponse.json({ error: String(e?.message) }, { status: 500 }),
  readJson: async (r: NextRequest) => r.json().catch(() => null),
  withPlan: vi.fn(async (a: any) => a),
}))
vi.mock('@/lib/social/owner', () => ({ socialOwner: vi.fn() }))
vi.mock('@/lib/meta-ads/owner', () => ({
  metaAdsOwner: vi.fn(async () => 'meta-t1'),
  isEcomMetaAds: () => false,
  ecomMetaAdsWriteMode: () => 'live',
  metaAdsKeyOfSocial: (o: any) => o,
}))
vi.mock('@/lib/meta-ads/campaigns', () => ({ loadWizardBootstrap: vi.fn() }))
vi.mock('@/lib/meta-ads/promotions', () => ({ promotePost: vi.fn() }))
vi.mock('@/lib/meta-ads/post-creative', () => {
  class PromoteError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { PromoteError, loadPromotablePost: vi.fn(), postEligibility: vi.fn() }
})

import { GET, POST } from '@admin/app/api/(admin)/admin/social-posts/[id]/promote/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { socialOwner } from '@/lib/social/owner'
import { loadWizardBootstrap } from '@/lib/meta-ads/campaigns'
import { promotePost } from '@/lib/meta-ads/promotions'
import { PromoteError, loadPromotablePost, postEligibility } from '@/lib/meta-ads/post-creative'

const ID = '2d1c1b1e-6a7e-4c0f-9a0e-3f3b1f6f2a11'
const ctx = { params: Promise.resolve({ id: ID }) }
const get = () => new NextRequest(`http://localhost/api/admin/social-posts/${ID}/promote`)
const post = (body: unknown) => new NextRequest(`http://localhost/api/admin/social-posts/${ID}/promote`, { method: 'POST', body: JSON.stringify(body) })
const spec = {
  name: 'Boost',
  objective: 'OUTCOME_ENGAGEMENT',
  budget: { level: 'adset', type: 'daily', amount: 200 },
  schedule: { start: null, end: null },
  audience: { locations: [{ type: 'country', key: 'IN', name: 'India' }], ageMin: 18, ageMax: 65 },
  placements: { automatic: true, platforms: [] },
}
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(withPlan).mockImplementation(async (a: any) => a)
  vi.mocked(socialOwner).mockResolvedValue('t1')
})

describe('promote route gate', () => {
  it('needs social:write and the Meta Ads campaign scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(403))
    expect((await GET(get(), ctx)).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValueOnce({ adminId: 'a1' } as any).mockResolvedValueOnce(deny(403))
    expect((await POST(post({ spec }), ctx)).status).toBe(403)
    expect(vi.mocked(requireAdminScope).mock.calls.map(c => c[1])).toEqual(['social:write', 'social:write', 'meta_ads_campaigns:write'])
    expect(promotePost).not.toHaveBeenCalled()
  })

  it('applies the plan gate to stores but not controller members', async () => {
    vi.mocked(loadPromotablePost).mockResolvedValue({ id: ID, platform: 'fb' } as any)
    vi.mocked(postEligibility).mockResolvedValue({ eligible: true, reason: null })
    vi.mocked(loadWizardBootstrap).mockResolvedValue({ currency: 'INR', adAccountId: 'act_1', page: null, defaultLocation: {} } as any)
    await GET(get(), ctx)
    expect(withPlan).toHaveBeenCalledWith(expect.anything(), 'meta_ads_campaigns:write', expect.any(String))
    vi.mocked(withPlan).mockClear()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', controller: { userId: 'u' } } as any)
    await GET(get(), ctx)
    expect(withPlan).not.toHaveBeenCalled()
  })
})

describe('GET', () => {
  it('returns the post, eligibility and ad account for the caller owner', async () => {
    vi.mocked(loadPromotablePost).mockResolvedValue({ id: ID, platform: 'ig', caption: 'Hi', image_url: null, permalink: null, link_url: null } as any)
    vi.mocked(postEligibility).mockResolvedValue({ eligible: false, reason: 'Nope' })
    vi.mocked(loadWizardBootstrap).mockResolvedValue({ currency: 'INR', adAccountId: 'act_1', page: { id: 'pg' }, defaultLocation: { key: 'IN' } } as any)
    const body = await (await GET(get(), ctx)).json()
    expect(loadPromotablePost).toHaveBeenCalledWith('t1', ID)
    expect(loadWizardBootstrap).toHaveBeenCalledWith('meta-t1')
    expect(body).toMatchObject({ eligible: false, reason: 'Nope', currency: 'INR', writeMode: 'live', post: { id: ID, platform: 'ig' } })
  })

  it('maps a promote error to its status', async () => {
    vi.mocked(loadPromotablePost).mockRejectedValue(new PromoteError('Post not found.', 404))
    const res = await GET(get(), ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Post not found.' })
  })
})

describe('POST', () => {
  it('rejects a bad spec before anything is sent', async () => {
    const res = await POST(post({ spec: { name: '' }, preview: true }), ctx)
    expect(res.status).toBe(400)
    expect(promotePost).not.toHaveBeenCalled()
  })

  it('previews or creates for the caller owner and the path post', async () => {
    vi.mocked(promotePost).mockResolvedValue({ ok: true, preview: true, summary: 's', problems: [] } as any)
    const res = await POST(post({ spec, preview: true }), ctx)
    expect(res.status).toBe(200)
    expect(promotePost).toHaveBeenCalledWith(expect.objectContaining({ socialOwner: 't1', postId: ID, preview: true }))
    vi.mocked(promotePost).mockResolvedValue({ ok: false, preview: false, summary: 's', problems: ['x'] } as any)
    expect((await POST(post({ spec }), ctx)).status).toBe(400)
    expect(vi.mocked(promotePost).mock.calls[1][0].preview).toBe(false)
  })

  it('ignores a client-supplied post id in the body', async () => {
    vi.mocked(promotePost).mockResolvedValue({ ok: true, preview: true, summary: '', problems: [] } as any)
    await POST(post({ spec: { ...spec, creative: { kind: 'post', postId: 'someone-else' } }, preview: true }), ctx)
    expect(vi.mocked(promotePost).mock.calls[0][0].postId).toBe(ID)
  })
})
