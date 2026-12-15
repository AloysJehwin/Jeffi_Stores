import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.fn()
const insights = vi.fn()
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query }) }))
vi.mock('@/lib/meta-ads/client', () => ({
  actOf: (id: string) => (id.startsWith('act_') ? id : `act_${id}`),
  metaAdsGraph: vi.fn(async () => ({ graph: { all: insights }, cfg: { ad_account_id: '123' } })),
}))
const mode = vi.fn(() => 'live')
vi.mock('@/lib/meta-ads/owner', () => ({
  ecomMetaAdsWriteMode: () => mode(),
  isEcomMetaAds: (o: string) => o === 'ecom',
  metaAdsKeyOfSocial: (o: string | null) => o ?? 'platform',
  socialOwnerOfMetaAds: (o: string) => (o === 'platform' ? null : o),
}))
const create = vi.fn()
vi.mock('@/lib/meta-ads/campaigns', () => ({ createMetaCampaign: (...a: any[]) => create(...a) }))
vi.mock('@/lib/meta-ads/post-creative', () => ({ loadPromotablePost: vi.fn(async () => ({ id: '2d1c1b1e-6a7e-4c0f-9a0e-3f3b1f6f2a11', platform: 'fb', posted_id: '1_2' })) }))

import { listPromotions, promotePost, sourcePostsFor } from '@/lib/meta-ads/promotions'

const spec: any = {
  name: 'Boost',
  objective: 'OUTCOME_ENGAGEMENT',
  budget: { level: 'adset', type: 'daily', amount: 200 },
  schedule: { start: null, end: null },
  audience: { locations: [{ type: 'country', key: 'IN', name: 'India' }], ageMin: 18, ageMax: 65 },
  placements: { automatic: true, platforms: [] },
}
const made = { campaignId: 'c1', adsetId: 's1', adId: 'a1', creativeId: 'cr1' }
const actor = { adminId: 'a', email: 'a@x.in' }
beforeEach(() => {
  vi.resetAllMocks()
  mode.mockReturnValue('live')
})

describe('promotePost', () => {
  it('creates with the post creative, in the social owner meta scope, and records the link', async () => {
    create.mockResolvedValue({ ok: true, preview: false, summary: '', problems: [], result: made })
    query.mockResolvedValue({ rows: [{ id: 'r1', post_id: 'p', platform: 'fb', campaign_id: 'c1', status: 'paused', created_at: new Date() }] })
    const out = await promotePost({ socialOwner: 't1', postId: 'p', spec, actor, preview: false })
    expect(create.mock.calls[0][0].creative).toMatchObject({ kind: 'post' })
    expect(create.mock.calls[0][3]).toEqual({ owner: 't1' })
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0][1].slice(1, 3)).toEqual(['t1', '2d1c1b1e-6a7e-4c0f-9a0e-3f3b1f6f2a11'])
    expect(out.promotion?.campaignId).toBe('c1')
  })

  it('records nothing for a preview, a failure or ecom validate mode', async () => {
    create.mockResolvedValue({ ok: true, preview: true, summary: '', problems: [] })
    await promotePost({ socialOwner: 't1', postId: 'p', spec, actor, preview: true })
    create.mockResolvedValue({ ok: false, preview: false, summary: '', problems: ['x'] })
    await promotePost({ socialOwner: 't1', postId: 'p', spec, actor, preview: false })
    mode.mockReturnValue('validate')
    create.mockResolvedValue({ ok: true, preview: false, summary: '', problems: [], result: made })
    await promotePost({ socialOwner: 'ecom', postId: 'p', spec, actor, preview: false })
    expect(query).not.toHaveBeenCalled()
  })
})

describe('listPromotions', () => {
  const row = (o: any = {}) => ({ id: 'r1', post_id: 'p', platform: 'fb', campaign_id: 'c1', ad_account_id: 'act_123', objective: 'OUTCOME_ENGAGEMENT', status: 'paused', created_at: new Date(), spend: '0', metrics_at: null, ...o })

  it('refreshes stale metrics with one insights call and saves them', async () => {
    query.mockResolvedValueOnce({ rows: [row(), row({ id: 'r2', campaign_id: 'c2' })] }).mockResolvedValue({ rows: [{ ...row(), spend: '40', results: '9', result_type: 'engagements', metrics_at: new Date() }] })
    insights.mockResolvedValue([{ campaign_id: 'c1', spend: '40', impressions: '100', reach: '80', clicks: '5', actions: [{ action_type: 'post_engagement', value: '9' }] }])
    const out = await listPromotions('t1')
    expect(insights).toHaveBeenCalledTimes(1)
    expect(insights.mock.calls[0][0]).toBe('act_123/insights')
    expect(JSON.parse(insights.mock.calls[0][1].filtering)[0]).toMatchObject({ field: 'campaign.id', operator: 'IN', value: ['c1', 'c2'] })
    expect(out[0]).toMatchObject({ spend: 40, results: 9 })
  })

  it('keeps fresh snapshots and survives a Meta failure', async () => {
    query.mockResolvedValueOnce({ rows: [row({ metrics_at: new Date() })] })
    expect(await listPromotions('t1')).toHaveLength(1)
    expect(insights).not.toHaveBeenCalled()
    query.mockResolvedValueOnce({ rows: [row()] })
    insights.mockRejectedValue(new Error('down'))
    expect(await listPromotions(null)).toHaveLength(1)
    expect(query.mock.calls[1][0]).toContain('tenant_id IS NULL')
  })

  it('skips metrics when asked', async () => {
    query.mockResolvedValueOnce({ rows: [row()] })
    await listPromotions('t1', ['p'], { metrics: false })
    expect(insights).not.toHaveBeenCalled()
  })
})

describe('sourcePostsFor', () => {
  it('maps campaigns to their posts, flagship as tenant NULL', async () => {
    query.mockResolvedValue({ rows: [{ campaign_id: 'c1', post_id: 'p', platform: 'ig', permalink: 'https://i/p', caption: 'Hi' }] })
    expect(await sourcePostsFor('platform', ['c1'])).toEqual({ c1: { postId: 'p', platform: 'ig', permalink: 'https://i/p', caption: 'Hi' } })
    expect(query.mock.calls[0][0]).toContain('tenant_id IS NULL')
    expect(await sourcePostsFor('platform', [])).toEqual({})
  })
})
