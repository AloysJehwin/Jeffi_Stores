import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// A Showcase's generate and "Design this page again": the first design free, then a redesign for a flat ₹199 from the
// workspace's wallet, asked for with the price the studio showed. A store's design is paid for in Your site first; one
// promised free before that waits for the plan's payment (its setup starts it). Nothing here reaches the AI.

const m = vi.hoisted(() => ({
  owner: vi.fn(),
  session: vi.fn(),
  claimBuild: vi.fn(),
  claimPaidBuild: vi.fn(),
  aiUp: vi.fn(),
  site: vi.fn(),
  walletTenant: vi.fn(),
  workspace: vi.fn(),
  balance: vi.fn(),
  freeBuild: vi.fn(),
  paidBuild: vi.fn(),
  storeBuild: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }) }))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: m.owner }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/site/ai-status', () => ({ AI_UNAVAILABLE_CODE: 'ai_unavailable', AI_UNAVAILABLE_MESSAGE: 'AI is down.', siteAiAvailable: m.aiUp }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  getStudioSession: m.session,
  buildRunning: (s: { status: string }) => s.status === 'building',
  claimBuild: m.claimBuild,
  claimPaidBuild: m.claimPaidBuild,
  claimRebuild: vi.fn(),
  refundTweaks: vi.fn(),
  spendTweaks: vi.fn(),
}))
vi.mock('@controller/lib/site-studio/build', () => ({ reload: vi.fn().mockResolvedValue(null), runStudioBuild: m.storeBuild, runPageRebuild: vi.fn(), FREE_RETRIES: 2 }))
vi.mock('@controller/lib/site-studio/funded', () => ({ freeBudgetLeft: () => 100 }))
vi.mock('@/lib/site/studio', () => ({ CARD_KEY: 'store:card' }))
vi.mock('@/lib/site/themes/catalog', () => ({ themeOfDirection: () => null }))
vi.mock('@controller/lib/showcase-builder/build', () => ({ runShowcaseBuild: m.freeBuild, runShowcasePaidBuild: m.paidBuild, WALLET_URL: '/dashboard/wallet' }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ sessionShowcase: m.site }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: m.walletTenant }))
vi.mock('@/lib/showcase/workspace', () => ({ ensureShowcaseWorkspace: m.workspace }))
vi.mock('@/lib/payments/wallet', () => ({
  walletCanPay: async (id: string, amount: number) => {
    const w = await m.balance(id)
    return { ok: w.balance - amount >= w.minBalance, balance: w.balance, floor: w.minBalance, unlimited: false, shortInr: Math.max(0, Math.round((amount + w.minBalance - w.balance) * 100) / 100) }
  },
}))

import { POST as generate } from '@controller/app/api/(ecom)/ecom/onboard/studio/generate/route'
import { POST as regenerate } from '@controller/app/api/(ecom)/ecom/onboard/studio/regenerate-page/route'

const TENANT = '11111111-1111-1111-1111-111111111111'
const SITE = { id: 'site-1', ownerId: 'o-1', slug: 'lens', tenantId: null, status: 'draft', business: { name: 'Lens' } }
const HOUR_AGO = new Date(Date.now() - 3600_000).toISOString()
/** A Showcase whose free design is done: the next one is a redesign. */
const designed = (over: Record<string, unknown> = {}) => ({
  id: 'sess-1',
  product: 'showcase',
  status: 'ready',
  direction: { id: 'd' },
  plan: { pages: [{ key: 'showcase:home' }] },
  pages: { 'showcase:home': { order: ['b1'] } },
  free_used_at: HOUR_AGO,
  generated_at: HOUR_AGO,
  spent_inr: 40,
  tweaks_today: 0,
  tweaks_day: null,
  updated_at: HOUR_AGO,
  ...over,
})

const post = (route: (r: NextRequest) => Promise<Response>, path: string, body: object) =>
  route(new NextRequest(`http://ecom.localhost/api/ecom/onboard/studio/${path}?product=showcase`, { method: 'POST', body: JSON.stringify(body) }))
const json = async (res: Response) => ({ status: res.status, body: await res.json() })

beforeEach(() => {
  vi.clearAllMocks()
  m.owner.mockResolvedValue({ id: 'o-1' })
  m.session.mockResolvedValue(designed())
  m.aiUp.mockResolvedValue(true)
  m.site.mockResolvedValue(SITE)
  m.walletTenant.mockResolvedValue(TENANT)
  m.workspace.mockResolvedValue(null)
  m.balance.mockResolvedValue({ balance: 500, minBalance: 0, currency: 'INR' })
  m.claimBuild.mockImplementation(async (id: string) => ({ ...designed(), id, status: 'building' }))
  m.claimPaidBuild.mockImplementation(async (id: string) => ({ ...designed(), id, status: 'building' }))
  m.freeBuild.mockResolvedValue(null)
  m.paidBuild.mockResolvedValue({ session: null, chargedInr: 199 })
})

describe('POST /api/ecom/onboard/studio/generate (a Showcase redesign)', () => {
  it('asks for the ₹199 first: without expect it is a 409 price_changed, and nothing is read or run', async () => {
    const r = await json(await post(generate, 'generate', {}))
    expect(r).toEqual({ status: 409, body: { error: 'Your free design is used. Designing your page again costs ₹199 from your wallet.', code: 'price_changed', priceInr: 199 } })
    expect(m.balance).not.toHaveBeenCalled()
    expect(m.claimPaidBuild).not.toHaveBeenCalled()
  })

  it('refuses a price the owner was not shown', async () => {
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 50 }))
    expect(r.status).toBe(409)
    expect(r.body).toMatchObject({ code: 'price_changed', priceInr: 199 })
    expect(m.claimPaidBuild).not.toHaveBeenCalled()
  })

  it('tells a wallet below ₹199 what to add and where, before anything runs', async () => {
    m.balance.mockResolvedValue({ balance: 40, minBalance: 0, currency: 'INR' })
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))
    expect(r).toEqual({
      status: 402,
      body: {
        error: 'Add ₹159 to your wallet to design your page again. A redesign costs ₹199; your wallet has ₹40.',
        code: 'wallet_low',
        balanceInr: 40,
        minBalanceInr: 0,
        neededInr: 159,
        priceInr: 199,
        topUpUrl: '/dashboard/wallet',
      },
    })
    expect(m.balance).toHaveBeenCalledWith(TENANT)
    expect(m.claimPaidBuild).not.toHaveBeenCalled()
    expect(m.paidBuild).not.toHaveBeenCalled()
  })

  it('keeps the wallet’s minimum balance, and says so', async () => {
    m.balance.mockResolvedValue({ balance: 120, minBalance: 100, currency: 'INR' })
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))
    expect(r.status).toBe(402)
    expect(r.body).toMatchObject({ neededInr: 179, minBalanceInr: 100 })
    expect(r.body.error).toBe('Add ₹179 to your wallet to design your page again. A redesign costs ₹199; your wallet has ₹120, and keeps ₹100 as its minimum balance.')
  })

  it('starts the redesign with exactly ₹199 in the wallet, paid by the site’s workspace', async () => {
    m.balance.mockResolvedValue({ balance: 199, minBalance: 0, currency: 'INR' })
    const res = await post(generate, 'generate', { expect: 'paid', priceInr: 199 })
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(await res.text()).toContain('event: done')
    expect(m.claimPaidBuild).toHaveBeenCalledWith('sess-1')
    expect(m.paidBuild).toHaveBeenCalledWith(expect.objectContaining({ id: 'sess-1' }), expect.objectContaining({ id: 'site-1', tenantId: TENANT }), expect.any(Function))
    expect(m.freeBuild).not.toHaveBeenCalled()
  })

  it('refuses a studio that sends no price, so nobody pays one they did not see', async () => {
    const r = await json(await post(generate, 'generate', { expect: 'paid' }))
    expect(r).toMatchObject({ status: 409, body: { code: 'price_changed', priceInr: 199 } })
    expect(m.paidBuild).not.toHaveBeenCalled()
  })

  it('gives a draft without a workspace the one it would get on publishing, else says to try again with no top-up link', async () => {
    m.walletTenant.mockResolvedValue(null)
    m.workspace.mockResolvedValue(TENANT)
    const ok = await post(generate, 'generate', { expect: 'paid', priceInr: 199 })
    await ok.text()
    expect(m.workspace).toHaveBeenCalledWith(SITE)
    expect(m.paidBuild).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ tenantId: TENANT }), expect.any(Function))

    m.workspace.mockResolvedValue(null)
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))
    expect(r.status).toBe(402)
    expect(r.body).toMatchObject({ code: 'wallet_low', priceInr: 199, topUpUrl: null })
  })

  it('checks the platform’s own workspace wallet like any other (unlimited ones pass in walletCanPay)', async () => {
    m.walletTenant.mockResolvedValue('00000000-0000-0000-0000-000000000000')
    const res = await post(generate, 'generate', { expect: 'paid', priceInr: 199 })
    await res.text()
    expect(m.balance).toHaveBeenCalledWith('00000000-0000-0000-0000-000000000000')
    expect(m.paidBuild).toHaveBeenCalledTimes(1)
  })

  it('refuses with a 503 when the wallet cannot be read', async () => {
    m.balance.mockRejectedValue(new Error('db down'))
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))
    expect(r).toMatchObject({ status: 503, body: { code: 'wallet_unavailable' } })
    expect(m.claimPaidBuild).not.toHaveBeenCalled()
  })

  it('says so when Claude is unreachable, before any price or wallet', async () => {
    m.aiUp.mockResolvedValue(false)
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))
    expect(r.status).toBe(503)
    expect(r.body.code).toBe('ai_unavailable')
    expect(m.balance).not.toHaveBeenCalled()
  })
})

describe('the free design', () => {
  it('runs free while it is unused, never touching the wallet', async () => {
    m.session.mockResolvedValue(designed({ free_used_at: null, generated_at: null, spent_inr: 0 }))
    const res = await post(generate, 'generate', {})
    await res.text()
    expect(m.claimBuild).toHaveBeenCalledWith('sess-1')
    expect(m.freeBuild).toHaveBeenCalledTimes(1)
    expect(m.balance).not.toHaveBeenCalled()
    expect(m.paidBuild).not.toHaveBeenCalled()
  })

  it('stays free after one that failed (claimed, never generated), so it is not charged', async () => {
    m.session.mockResolvedValue(designed({ status: 'failed', generated_at: null, spent_inr: 12 }))
    const res = await post(generate, 'generate', {})
    await res.text()
    expect(m.freeBuild).toHaveBeenCalledTimes(1)
    expect(m.paidBuild).not.toHaveBeenCalled()
    expect(m.balance).not.toHaveBeenCalled()
  })

  it('answers with the ₹199 when another tab used it first', async () => {
    m.session.mockResolvedValue(designed({ free_used_at: null, generated_at: null, spent_inr: 0 }))
    m.claimBuild.mockResolvedValue(null)
    const r = await json(await post(generate, 'generate', {}))
    expect(r.status).toBe(409)
    expect(r.body).toMatchObject({ code: 'price_changed', priceInr: 199 })
  })
})

describe('a store’s design', () => {
  const store = (over: Record<string, unknown> = {}) =>
    designed({ product: 'store', status: 'direction', plan: { pages: [{ key: 'store:home' }] }, pages: {}, free_used_at: null, generated_at: null, spent_inr: 0, ...over })
  const go = () => generate(new NextRequest('http://ecom.localhost/api/ecom/onboard/studio/generate', { method: 'POST', body: '{}' }))

  it('asks for its payment first, and starts nothing', async () => {
    m.session.mockResolvedValue(store())
    expect(await json(await go())).toMatchObject({ status: 402, body: { code: 'pay_first' } })
    m.session.mockResolvedValue(store({ design_paid_at: HOUR_AGO, design_kind: 'theme' }))
    expect(await json(await go())).toMatchObject({ status: 402, body: { code: 'pay_first' } })
    expect(m.claimBuild).not.toHaveBeenCalled()
    expect(m.storeBuild).not.toHaveBeenCalled()
  })

  it('starts once paid for', async () => {
    m.session.mockResolvedValue(store({ design_paid_at: HOUR_AGO, design_kind: 'ai' }))
    await (await go()).text()
    expect(m.claimBuild).toHaveBeenCalledWith('sess-1')
    expect(m.storeBuild).toHaveBeenCalledTimes(1)
  })

  it('one promised free before payment moved into Your site waits for the plan’s payment', async () => {
    m.session.mockResolvedValue(store({ free_promised_at: HOUR_AGO }))
    expect(await json(await go())).toMatchObject({ status: 403, body: { code: 'after_payment' } })
    expect(m.claimBuild).not.toHaveBeenCalled()
  })

  it('resumes one already begun that stopped', async () => {
    m.session.mockResolvedValue(store({ status: 'failed', free_used_at: HOUR_AGO, spent_inr: 12 }))
    await (await go()).text()
    expect(m.claimBuild).toHaveBeenCalledWith('sess-1')
    expect(m.storeBuild).toHaveBeenCalledTimes(1)
  })

  it('is used once finished', async () => {
    m.session.mockResolvedValue(store({ status: 'ready', free_used_at: HOUR_AGO, generated_at: HOUR_AGO }))
    expect(await json(await go())).toMatchObject({ status: 403, body: { code: 'after_live', error: expect.stringContaining('was free') } })
    expect(m.storeBuild).not.toHaveBeenCalled()
  })

  it('a paid design once finished is not called free', async () => {
    m.session.mockResolvedValue(store({ status: 'ready', free_used_at: HOUR_AGO, generated_at: HOUR_AGO, design_paid_at: HOUR_AGO, design_kind: 'ai' }))
    const { status, body } = await json(await go())
    expect(status).toBe(403)
    expect(body.error).toContain('paid AI design')
    expect(body.error).not.toMatch(/\bfree\b/i)
  })
})

describe('POST /api/ecom/onboard/studio/regenerate-page ("Design this page again")', () => {
  it('is the same redesign: priced, checked against the wallet, then run', async () => {
    const asked = await json(await post(regenerate, 'regenerate-page', { page: 'showcase:home' }))
    expect(asked).toMatchObject({ status: 409, body: { code: 'price_changed', priceInr: 199 } })

    m.balance.mockResolvedValue({ balance: 0, minBalance: 0, currency: 'INR' })
    const short = await json(await post(regenerate, 'regenerate-page', { page: 'showcase:home', expect: 'paid', priceInr: 199 }))
    expect(short).toMatchObject({ status: 402, body: { code: 'wallet_low', neededInr: 199, topUpUrl: '/dashboard/wallet' } })

    m.balance.mockResolvedValue({ balance: 250, minBalance: 0, currency: 'INR' })
    const res = await post(regenerate, 'regenerate-page', { page: 'showcase:home', expect: 'paid', priceInr: 199 })
    await res.text()
    expect(m.paidBuild).toHaveBeenCalledTimes(1)
  })
})
