import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ getIntegrationCredential: vi.fn(), saveIntegrationCredential: vi.fn(), deleteIntegrationCredential: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn(async () => null) }))
vi.mock('@/lib/crypto/token-cipher', () => ({ decryptToken: (s: string) => s, encryptToken: (s: string) => s }))
vi.mock('@/lib/social/accounts', () => ({ listAccounts: vi.fn(async () => []) }))
vi.mock('@/lib/social/catalog', () => ({ savedCatalog: vi.fn() }))
vi.mock('@/lib/social/posts', () => ({ getScopedPost: vi.fn() }))
vi.mock('@/lib/meta-ads/owner', () => ({ isEcomMetaAds: () => false, metaChangeRunner: vi.fn(), socialOwnerOfMetaAds: () => null }))

import { MadsCampaignSpecSchema, specProblems, type MadsCampaignInput } from '@/lib/meta-ads/campaign-spec'
import { INDIA, adSetParams, campaignParams, catalogCreativeParams, createMetaCampaign, homeLocation, targetingOf } from '@/lib/meta-ads/campaigns'
import { editParams } from '@/lib/meta-ads/manage'
import { enforceMetaCopy } from '@/lib/meta-ads/ad-copy'
import { metaChangeRunner } from '@/lib/meta-ads/owner'
import { getIntegrationCredential } from '@/lib/tenant-registry'
import { queryOne } from '@/lib/shared/db'

const base: MadsCampaignInput = {
  name: 'Spring',
  objective: 'OUTCOME_SALES',
  budget: { level: 'adset', type: 'daily', amount: 500 },
  schedule: { start: null, end: null },
  audience: { locations: [{ type: 'country', key: 'IN', name: 'India' }, { type: 'city', key: '123', name: 'Kochi' }], ageMin: 30, ageMax: 50, gender: 'female', advantage: true },
  placements: { automatic: true, platforms: [] },
  creative: { kind: 'image', productId: null, imageUrl: 'https://s.in/a.jpg', link: 'https://s.in/p', message: 'Buy', headline: 'Bolt', cta: 'SHOP_NOW' },
}
const spec = (over: Partial<MadsCampaignInput> = {}) => MadsCampaignSpecSchema.parse({ ...base, ...over })
const NOW = new Date('2026-12-14T00:00:00Z')

describe('default location', () => {
  it('is the whole of the store country, India as before', () => {
    expect(homeLocation('IN')).toEqual(INDIA)
    expect(homeLocation(' de ')).toEqual({ key: 'DE', name: 'Germany', type: 'country', countryCode: 'DE' })
    expect(homeLocation('XX')).toEqual(INDIA)
  })
})

describe('new Meta campaign builders', () => {
  it('keeps every object paused and puts the budget on the ad set by default', () => {
    const c = campaignParams(spec())
    expect(c).toMatchObject({ objective: 'OUTCOME_SALES', status: 'PAUSED', special_ad_categories: [], is_adset_budget_sharing_enabled: false })
    expect(c).not.toHaveProperty('daily_budget')
    const a = adSetParams(spec(), '9', { pixelId: 'px' })
    expect(a).toMatchObject({ campaign_id: '9', status: 'PAUSED', daily_budget: '50000', optimization_goal: 'OFFSITE_CONVERSIONS' })
    expect(a.promoted_object).toEqual({ pixel_id: 'px', custom_event_type: 'PURCHASE' })
  })

  it('moves the budget to the campaign with Advantage campaign budget', () => {
    const s = spec({ budget: { level: 'campaign', type: 'lifetime', amount: 3000 } })
    expect(campaignParams(s)).toMatchObject({ lifetime_budget: '300000', bid_strategy: 'LOWEST_COST_WITHOUT_CAP' })
    expect(adSetParams(s, '9')).not.toHaveProperty('lifetime_budget')
  })

  it('relaxes age and gender under Advantage+ audience and keeps them otherwise', () => {
    expect(targetingOf(spec())).toEqual({
      geo_locations: { countries: ['IN'], cities: [{ key: '123' }] },
      age_min: 25,
      age_max: 65,
      targeting_automation: { advantage_audience: 1 },
    })
    const manual = spec({ audience: { ...base.audience, advantage: false }, placements: { automatic: false, platforms: ['instagram'] } })
    expect(targetingOf(manual)).toMatchObject({ age_min: 30, age_max: 50, genders: [2], publisher_platforms: ['instagram'] })
  })

  it('builds a catalogue ad on the product set', () => {
    const s = spec({ creative: { kind: 'catalog', productSetId: '77', link: 'https://s.in', message: 'New in', cta: 'SHOP_NOW' } })
    expect(campaignParams(s, { catalogId: 'cat' }).promoted_object).toEqual({ product_catalog_id: 'cat' })
    expect((adSetParams(s, '9', { pixelId: 'px' }).promoted_object as any).product_set_id).toBe('77')
    const cr = catalogCreativeParams(s, { pageId: 'pg', igUserId: null } as any, '55')
    expect(cr).toMatchObject({ product_set_id: '77', object_story_spec: { page_id: 'pg', template_data: { name: '{{product.name}}' } } })
  })

  it('lists what stops a campaign before Meta is asked', () => {
    const s = spec({ budget: { level: 'adset', type: 'lifetime', amount: 50 }, bidStrategy: 'COST_CAP', placements: { automatic: false, platforms: [] } })
    expect(specProblems(s, { now: NOW, pixelId: null, hasPage: false })).toEqual([
      'A lifetime budget needs an end date.',
      'Set the cost per result to aim for.',
      'With Advantage+ audience the minimum age can be at most 25.',
      'Pick Facebook, Instagram or both.',
      'Sales campaigns need the store pixel: set it on the Conversions API tab.',
      'Connect a Facebook Page under Social first; Meta ads run from a Page.',
    ])
    expect(specProblems(spec({ audience: { ...base.audience, ageMin: 18 } }), { now: NOW, pixelId: 'px', hasPage: true })).toEqual([])
  })
})

describe('an ad for a product', () => {
  it('stops when the store does not list the product on Meta', async () => {
    vi.mocked(getIntegrationCredential).mockResolvedValue({ status: 'connected', config_enc: JSON.stringify({ access_token: 't', ad_account_id: '1', pixel_id: 'px' }) } as any)
    vi.mocked(queryOne).mockResolvedValue({ name: 'Bolt', brand_id: null, brand: null, listed: false } as any)
    vi.mocked(metaChangeRunner).mockReturnValue((async (change: any) => ({ ok: false, problems: await change.validate() })) as any)
    const s = spec({ creative: { ...base.creative, productId: '2d1c1b1e-6a7e-4c0f-9a0e-3f3b1f6f2a11' } as any })
    const { problems } = await createMetaCampaign(s, { adminId: null, email: null }, true, { owner: 'store' })
    expect(problems).toContain("Your store does not list Bolt on Meta (the product's Channels tab).")
  })
})

describe('edits to existing objects', () => {
  const adset = { name: 'A', daily_budget: '500', lifetime_budget: null, start_time: '2026-12-01T00:00:00Z', end_time: null }

  it('sends only what changed, in minor units', () => {
    expect(editParams({ action: 'edit', level: 'adset', id: '1', name: 'B', budget: { type: 'daily', amount: 800 } }, adset, NOW)).toEqual({
      params: { name: 'B', daily_budget: '80000' },
      problems: [],
    })
    expect(editParams({ action: 'edit', level: 'adset', id: '1', name: 'A' }, adset, NOW).problems).toEqual(['Nothing to change.'])
  })

  it('refuses budget type switches, schedules off the ad set and past end dates', () => {
    expect(editParams({ action: 'edit', level: 'adset', id: '1', budget: { type: 'lifetime', amount: 900 } }, adset, NOW).problems[0]).toMatch(/does not switch/)
    expect(editParams({ action: 'edit', level: 'campaign', id: '1', end: '2027-01-01T00:00:00Z' }, adset, NOW).problems).toEqual(['The schedule is set on the ad set.'])
    expect(editParams({ action: 'edit', level: 'adset', id: '1', end: '2026-12-10T00:00:00Z' }, adset, NOW).problems).toContain('The end date has passed.')
    expect(editParams({ action: 'edit', level: 'ad', id: '1', budget: { type: 'daily', amount: 900 } }, adset, NOW).problems[0]).toMatch(/Ads have no budget/)
  })

  it('clears an end date unless the budget is lifetime', () => {
    const ending = { ...adset, end_time: '2027-01-01T00:00:00Z' }
    expect(editParams({ action: 'edit', level: 'adset', id: '1', end: null }, ending, NOW).params).toEqual({ end_time: '0' })
    expect(editParams({ action: 'edit', level: 'adset', id: '1', end: null }, { ...ending, daily_budget: null, lifetime_budget: '9000' }, NOW).problems).toContain(
      'A lifetime budget needs an end date.'
    )
  })

  it('reads the "0" Meta reports for the unused budget type as no budget', () => {
    const live = { ...adset, lifetime_budget: '0', end_time: '2027-01-01T00:00:00Z' }
    expect(editParams({ action: 'edit', level: 'adset', id: '1', end: null }, live, NOW).params).toEqual({ end_time: '0' })
    expect(editParams({ action: 'edit', level: 'adset', id: '1', budget: { type: 'lifetime', amount: 900 } }, live, NOW).problems[0]).toMatch(/does not switch/)
  })
})

describe('AI ad copy', () => {
  it('cleans, clips and caps what the model returns', () => {
    const out = enforceMetaCopy({
      primaryTexts: ['Tools for every job. Free delivery over 999.', 'Tools for every job. Free delivery over 999.', 7],
      headlines: ['Shop drills now', 'x'.repeat(60)],
      descriptions: ['Fast delivery', 'a', 'b', 'c'],
    })
    expect(out.primaryTexts).toEqual(['Tools for every job. Free delivery over 999.'])
    expect(out.headlines[0]).toBe('Shop drills now')
    expect(out.headlines.every(h => h.length <= 40)).toBe(true)
    expect(out.descriptions).toHaveLength(3)
    expect(out.dropped).toBeGreaterThanOrEqual(3)
  })
})

describe('post ads', () => {
  const POST = '2d1c1b1e-6a7e-4c0f-9a0e-3f3b1f6f2a11'
  const post = (o: Partial<MadsCampaignInput> = {}) =>
    spec({ objective: 'OUTCOME_ENGAGEMENT', creative: { kind: 'post', postId: POST }, audience: { locations: [{ type: 'country', key: 'IN', name: 'India' }], ageMin: 30, ageMax: 65, gender: 'all', advantage: false }, ...o })

  it('runs engagement ads on the post with the post engagement goal and a label', () => {
    const s = post()
    expect(campaignParams(s)).toMatchObject({ objective: 'OUTCOME_ENGAGEMENT', adlabels: [{ name: `jeffi_post_${POST}` }] })
    expect(adSetParams(s, '9', { pageId: 'pg' })).toMatchObject({ destination_type: 'ON_POST', optimization_goal: 'POST_ENGAGEMENT', promoted_object: { page_id: 'pg' } })
    expect(adSetParams(spec(), '9').destination_type).toBe('WEBSITE')
  })

  it('needs engagement or traffic, and a link for traffic, but no pixel', () => {
    const ok = { now: NOW, pixelId: null, hasPage: true }
    expect(specProblems(post(), ok)).toEqual([])
    expect(specProblems(post({ objective: 'OUTCOME_SALES' }), ok)).toContain('A post ad runs in an Engagement or Traffic campaign.')
    expect(specProblems(post({ objective: 'OUTCOME_TRAFFIC' }), ok)).toContain('Add the link the post sends people to.')
    expect(specProblems(post({ objective: 'OUTCOME_TRAFFIC', creative: { kind: 'post', postId: POST, link: 'https://s.in/p' } }), { ...ok, hasInstagram: true })).toEqual([])
  })

  it('keeps engagement for posts only', () => {
    expect(specProblems(spec({ objective: 'OUTCOME_ENGAGEMENT' }), { now: NOW, hasPage: true })).toContain('Engagement campaigns promote an existing post.')
  })
})
