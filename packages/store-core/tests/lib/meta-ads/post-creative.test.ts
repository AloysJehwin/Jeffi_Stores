import { describe, it, expect, vi, beforeEach } from 'vitest'

const get = vi.fn()
vi.mock('@/lib/meta-ads/client', () => ({ MetaGraph: class { get = get } }))
vi.mock('@/lib/meta-ads/owner', () => ({ socialOwnerOfMetaAds: (o: string) => (o === 'platform' ? null : o) }))
vi.mock('@/lib/social/accounts', () => ({ authFor: vi.fn(async () => ({ accessToken: 'tok', targetId: 'pg' })) }))
vi.mock('@/lib/social/posts', () => ({ getScopedPost: vi.fn() }))

import { PromoteError, loadPromotablePost, postCreativeParams, postEligibility, postLabel } from '@/lib/meta-ads/post-creative'
import { getScopedPost } from '@/lib/social/posts'

const post = (o: any = {}) => ({ id: 'p1', platform: 'fb', status: 'posted', posted_id: '1_2', tenant_id: 't1', ...o }) as any
const page = { pageId: 'pg', pageName: null, igUserId: 'ig1' }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('loadPromotablePost', () => {
  it('loads from the caller scope and refuses what cannot be promoted', async () => {
    vi.mocked(getScopedPost).mockResolvedValue(post())
    expect((await loadPromotablePost('t1', 'p1')).id).toBe('p1')
    expect(getScopedPost).toHaveBeenCalledWith('t1', 'p1')
    vi.mocked(getScopedPost).mockResolvedValueOnce(null)
    await expect(loadPromotablePost('t1', 'x')).rejects.toMatchObject({ status: 404 })
    vi.mocked(getScopedPost).mockResolvedValueOnce(post({ platform: 'youtube' }))
    await expect(loadPromotablePost('t1', 'p1')).rejects.toBeInstanceOf(PromoteError)
    vi.mocked(getScopedPost).mockResolvedValueOnce(post({ status: 'pending' }))
    await expect(loadPromotablePost('t1', 'p1')).rejects.toThrow(/Publish the post/)
    vi.mocked(getScopedPost).mockResolvedValueOnce(post({ posted_id: null }))
    await expect(loadPromotablePost('t1', 'p1')).rejects.toThrow(/Publish the post/)
  })
})

describe('postCreativeParams', () => {
  it('points a Facebook ad at the page post', async () => {
    const p = await postCreativeParams('t1', post(), page, { adsetId: '9' })
    expect(p).toMatchObject({ object_story_id: '1_2' })
    expect(get).not.toHaveBeenCalled()
  })

  it('resolves a bare Facebook id through page_story_id', async () => {
    get.mockResolvedValue({ page_story_id: 'pg_77' })
    expect(await postCreativeParams('t1', post({ posted_id: '77' }), page, { adsetId: '9' })).toMatchObject({ object_story_id: 'pg_77' })
    expect(get).toHaveBeenCalledWith('77', { fields: 'page_story_id' })
    get.mockResolvedValue({})
    await expect(postCreativeParams('t1', post({ posted_id: '77' }), page, { adsetId: '9' })).rejects.toThrow(/Could not find/)
  })

  it('uses the Instagram media for Instagram posts, with a button when asked', async () => {
    const p = await postCreativeParams('t1', post({ platform: 'ig', posted_id: 'm1' }), page, { adsetId: '9', cta: 'LEARN_MORE', link: 'https://s.in/p' })
    expect(p).toMatchObject({ object_id: 'pg', instagram_user_id: 'ig1', source_instagram_media_id: 'm1', call_to_action: { type: 'LEARN_MORE' } })
    expect(await postCreativeParams('t1', post({ platform: 'ig_reel', posted_id: 'm1' }), page, { adsetId: '9' })).not.toHaveProperty('call_to_action')
    await expect(postCreativeParams('t1', post({ platform: 'ig' }), { ...page, igUserId: null }, { adsetId: '9' })).rejects.toThrow(/Instagram/)
  })
})

describe('postEligibility', () => {
  it('reads Facebook and Instagram eligibility', async () => {
    get.mockResolvedValueOnce({ is_eligible_for_promotion: false })
    expect((await postEligibility('t1', post())).eligible).toBe(false)
    get.mockResolvedValueOnce({ is_eligible_for_promotion: true })
    expect(await postEligibility('t1', post())).toEqual({ eligible: true, reason: null })
    get.mockResolvedValueOnce({ boost_eligibility_info: { eligible_to_boost: false, boost_ineligible_reason: 'Music' } })
    const r = await postEligibility('t1', post({ platform: 'ig', posted_id: 'm1' }))
    expect(r.eligible).toBe(false)
    expect(r.reason).toMatch(/Music/)
  })

  it('does not block when Meta cannot answer', async () => {
    get.mockRejectedValueOnce(new Error('rate'))
    expect((await postEligibility('t1', post())).eligible).toBe(true)
  })
})

it('labels campaigns by post', () => expect(postLabel('abc')).toBe('jeffi_post_abc'))
