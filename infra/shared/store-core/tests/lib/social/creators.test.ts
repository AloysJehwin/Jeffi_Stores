import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/social/accounts', () => ({ authFor: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ getTenantSocialAccounts: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn() }))

import { authFor } from '@/lib/social/accounts'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { query, queryOne } from '@/lib/shared/db'
import { loadCreators, runCreatorAction } from '@/lib/social/creators'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const calls: { url: string; init: RequestInit }[] = []
let routes: [RegExp, (url: string, init: RequestInit) => Response][] = []
const on = (m: RegExp, r: (url: string, init: RequestInit) => Response) => routes.push([m, r])

const IG = { accessToken: 'igtok', targetId: 'ig1' }
const FB = { accessToken: 'fbtok', targetId: 'pg1' }
const ALL = ['instagram_branded_content_brand', 'instagram_branded_content_ads_brand', 'facebook_branded_content_ads_brand']
const remember = (list: unknown[]) => vi.mocked(queryOne).mockResolvedValue({ value: JSON.stringify(list) } as any)
const connect = (granted: string[] | null = ALL) => {
  vi.mocked(authFor).mockImplementation(async (_t, n) => (n === 'instagram' ? IG : FB) as any)
  vi.mocked(getTenantSocialAccounts).mockResolvedValue([{ provider: 'facebook', granted_scopes: granted }] as any)
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(queryOne).mockResolvedValue(null)
  vi.mocked(query).mockResolvedValue({ rows: [] } as any)
  calls.length = 0
  routes = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init })
      for (const [m, r] of routes) if (m.test(url)) return r(url, init)
      throw new Error(`unrouted ${init.method ?? 'GET'} ${url}`)
    })
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('loadCreators', () => {
  it('returns empty sections for a new brand', async () => {
    connect()
    on(/branded_content_tag_approval/, () => json({ data: [] }))
    on(/branded_content_ad_permissions/, () => json({ data: [] }))
    on(/\/pg1\?fields=business/, () => json({ business: { id: 'biz1' } }))
    on(/partnership-ads-advertisable-content/, () => json({ data: [] }))
    on(/fb-account-level-permissions/, () => json([]))
    on(/branded-content-posts/, () => json([]))
    const o = await loadCreators('t1')
    expect(o.instagram.extra?.creators).toEqual([])
    expect(o.instagram.posts).toEqual([])
    expect(o.facebook.permissions).toEqual([])
    expect(calls.find(c => c.url.includes('partnership-ads-advertisable-content'))!.url).toContain('biz1/')
  })

  it('maps creators, permissions and posts', async () => {
    connect()
    remember([{ id: '9', username: 'maker' }])
    on(/branded_content_tag_approval/, () => json({ data: [{ id: '9', username: 'maker' }] }))
    on(/branded_content_ad_permissions/, () => json({ data: [{ id: 'p1', creator_id: '9', creator_username: 'maker', permission_status: 'APPROVED' }] }))
    on(/\/pg1\?fields=business/, () => json({ business: { id: 'biz1' } }))
    on(/partnership-ads-advertisable-content/, () =>
      json({ data: [{ content_id: 'c1', permalink: 'https://x/p', creation_time: '2026-11-01', author: { display_name: 'Maker' }, partnership_info: [{ ad_eligibility: 'AD_READY', permission_status: 'APPROVED' }] }] })
    )
    on(/fb-account-level-permissions/, (_u, init) => {
      expect((init.headers as any).Authorization).toBe('Bearer fbtok')
      return json([{ id: 'f1', partner_page_id: 77, status: 2, permission_direction: 'sent' }])
    })
    on(/branded-content-posts/, () => json([{ fb_post_id: 'fp1', creator_page_name: 'Creator Page', created_at: '2026-11-02' }]))
    const o = await loadCreators('t1')
    expect(o.instagram.extra?.creators).toEqual([{ id: '9', username: 'maker' }])
    // Meta only answers for given ids: the remembered creators are asked about.
    expect(decodeURIComponent(calls.find(c => c.url.includes('branded_content_tag_approval'))!.url)).toContain('user_ids=["9"]')
    expect(o.instagram.permissions[0]).toMatchObject({ creator: 'maker', status: 'APPROVED' })
    expect(o.instagram.posts[0]).toMatchObject({ id: 'c1', adEligibility: 'AD_READY' })
    expect(o.facebook.permissions[0]).toMatchObject({ creatorId: '77', status: 'APPROVED (sent)' })
    expect(o.facebook.posts[0]).toMatchObject({ id: 'fp1', creator: 'Creator Page' })
  })

  it('flags missing scopes without calling Meta, and reports unconnected networks', async () => {
    connect(['instagram_branded_content_brand'])
    on(/branded_content_tag_approval/, () => json({ data: [] }))
    const o = await loadCreators('t1')
    expect(o.instagram.missingScopes).toEqual(['instagram_branded_content_ads_brand'])
    expect(o.facebook.missingScopes).toEqual(['facebook_branded_content_ads_brand'])
    expect(calls.every(c => c.url.includes('branded_content_tag_approval'))).toBe(true)
    vi.mocked(authFor).mockResolvedValue(null)
    expect((await loadCreators('t1')).facebook.connected).toBe(false)
  })

  it('keeps a section error local', async () => {
    connect()
    remember([{ id: '9', username: 'maker' }])
    on(/branded_content_tag_approval/, () => json({ error: { message: 'nope' } }, 400))
    on(/branded_content_ad_permissions/, () => json({ data: [] }))
    on(/\/pg1\?fields=business/, () => json({}))
    on(/fb-account-level-permissions/, () => json([]))
    on(/branded-content-posts/, () => json([]))
    const o = await loadCreators('t1')
    expect(o.instagram.extra?.creatorsError).toContain('nope')
    expect(o.instagram.postsError).toContain('Business portfolio')
  })
})

describe('runCreatorAction', () => {
  it('approves a creator by resolving the username first', async () => {
    connect()
    on(/ig1\?.*business_discovery/, () => json({ business_discovery: { id: '9', username: 'maker' } }))
    on(/ig1\/branded_content_tag_approval/, () => json({ success: true }))
    const r = await runCreatorAction('t1', { network: 'instagram', action: 'approve', username: '@maker' })
    expect(r.ok).toBe(true)
    expect(String(calls[1].init.body)).toContain('user_ids=%5B%229%22%5D')
    // The approved creator is remembered so the list can ask Meta about it.
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['ig_approved_creators', JSON.stringify([{ id: '9', username: 'maker' }])])
  })

  it('removes with DELETE and surfaces a rejected change', async () => {
    connect()
    on(/branded_content_tag_approval/, () => json({ success: false }))
    await expect(runCreatorAction('t1', { network: 'instagram', action: 'remove', creatorId: '9' })).rejects.toThrow(/did not accept/)
    expect(calls[0].init.method).toBe('DELETE')
  })

  it('requests and revokes Instagram ad permission', async () => {
    connect()
    on(/branded_content_ad_permissions/, () => json({ id: 'p1' }))
    await runCreatorAction('t1', { network: 'instagram', action: 'request_ad_permission', username: 'maker' })
    expect(String(calls[0].init.body)).toContain('creator_instagram_username=maker')
    await runCreatorAction('t1', { network: 'instagram', action: 'revoke_ad_permission', creatorId: '9' })
    expect(String(calls[1].init.body)).toContain('revoke=true')
  })

  it('sends Facebook permission actions and reports per-item failure', async () => {
    connect()
    on(/fb-account-level-permissions/, (_u, init) => {
      const [item] = JSON.parse(String(init.body))
      return json([item.action === 'send-request' ? { status: 'success' } : { status: 'failure', error_message: 'No active permission found' }])
    })
    await runCreatorAction('t1', { network: 'facebook', action: 'request_ad_permission', partnerPageId: '77' })
    expect(JSON.parse(String(calls[0].init.body))).toEqual([{ partner_page_id: 77, action: 'send-request' }])
    await expect(runCreatorAction('t1', { network: 'facebook', action: 'revoke_ad_permission', partnerPageId: '77' })).rejects.toThrow(/No active permission/)
    await expect(runCreatorAction('t1', { network: 'facebook', action: 'request_ad_permission', partnerPageId: 'abc' })).rejects.toThrow(/numeric/)
  })

  it('refuses when a permission is missing or the network is not connected', async () => {
    connect(['instagram_branded_content_ads_brand'])
    await expect(runCreatorAction('t1', { network: 'instagram', action: 'approve', username: 'maker' })).rejects.toThrow(/Reconnect Facebook in Accounts to allow instagram_branded_content_brand/)
    vi.mocked(authFor).mockResolvedValue(null)
    await expect(runCreatorAction('t1', { network: 'facebook', action: 'revoke_ad_permission', partnerPageId: '7' })).rejects.toThrow(/Connect Facebook/)
  })
})
