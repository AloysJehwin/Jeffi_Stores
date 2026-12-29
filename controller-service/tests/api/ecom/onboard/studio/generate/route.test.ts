import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// A Showcase's generate and "Design this page again": no free AI design any more (it is designed from the ready-made
// ones), only the redesign of one whose free design was used before them, for one flat price from the workspace's wallet
// (₹199 in India, a country's own in its currency), asked for with the price the studio showed. A store's design is paid
// for in Your site first; one promised free before that waits for the plan's payment (its setup starts it). Nothing here
// reaches the AI.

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
  setRate: vi.fn(),
  price: vi.fn(),
  terms: vi.fn(),
  fixPrices: vi.fn(),
  paidBuild: vi.fn(),
  storeBuild: vi.fn(),
  claim: vi.fn(),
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
vi.mock('@controller/lib/site-studio/corrections', () => ({ claimCorrection: m.claim, releaseCorrection: vi.fn(), runCorrection: vi.fn() }))
vi.mock('@/lib/site/studio', () => ({ CARD_KEY: 'store:card' }))
vi.mock('@/lib/site/themes/catalog', () => ({ themeOfDirection: () => null }))
vi.mock('@controller/lib/showcase-builder/build', () => ({ runShowcasePaidBuild: m.paidBuild, WALLET_URL: '/dashboard/wallet' }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ sessionShowcase: m.site }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: m.walletTenant }))
vi.mock('@/lib/showcase/workspace', () => ({ ensureShowcaseWorkspace: m.workspace }))
vi.mock('@controller/lib/region/item-price', () => ({ itemPriceFor: m.price }))
vi.mock('@controller/lib/region/country-prices', () => ({ storeTerms: m.terms, fixTenantPrices: m.fixPrices }))
vi.mock('@controller/lib/site-studio/prices', () => ({ studioPrices: async () => undefined }))
vi.mock('@/lib/payments/wallet', () => ({
  getWalletBalance: async (id: string) => m.balance(id),
  setWalletRate: m.setRate,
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
const rupees = (amount: number) => ({ amount, currency: 'INR', text: `₹${amount}` })
/** What the paid run is told: the price the owner confirmed and what the ledger gives for it. */
const pays = (amount: number, currency: string, inr: number) => expect.objectContaining({ price: { amount, currency }, charge: expect.objectContaining({ inr }) })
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
  m.setRate.mockResolvedValue({ ok: true, moved: 0 })
  m.price.mockResolvedValue({ amount: 199, currency: 'INR' })
  m.claimBuild.mockImplementation(async (id: string) => ({ ...designed(), id, status: 'building' }))
  m.claimPaidBuild.mockImplementation(async (id: string) => ({ ...designed(), id, status: 'building' }))
  m.paidBuild.mockResolvedValue({ session: null, chargedInr: 199 })
})

describe('POST /api/ecom/onboard/studio/generate (a Showcase redesign)', () => {
  it('asks for the ₹199 first: without expect it is a 409 price_changed, and nothing is read or run', async () => {
    const r = await json(await post(generate, 'generate', {}))
    expect(r).toEqual({ status: 409, body: { error: 'Your free design is used. Designing your page again costs ₹199 from your wallet.', code: 'price_changed', priceInr: 199, price: rupees(199) } })
    expect(m.price).toHaveBeenCalledWith('showcase_redesign', { tenantId: TENANT })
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
        balance: rupees(40),
        minBalance: rupees(0),
        needed: rupees(159),
        price: rupees(199),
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
    expect(m.paidBuild).toHaveBeenCalledWith(expect.objectContaining({ id: 'sess-1' }), expect.objectContaining({ id: 'site-1', tenantId: TENANT }), expect.any(Function), pays(199, 'INR', 199))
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
    expect(m.paidBuild).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ tenantId: TENANT }), expect.any(Function), pays(199, 'INR', 199))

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

  it('refuses with a 503 when the wallet or the price cannot be read', async () => {
    m.balance.mockRejectedValue(new Error('db down'))
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))
    expect(r).toMatchObject({ status: 503, body: { code: 'wallet_unavailable' } })
    m.price.mockRejectedValue(new Error('db down'))
    expect(await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))).toMatchObject({ status: 503, body: { code: 'wallet_unavailable' } })
    expect(m.claimPaidBuild).not.toHaveBeenCalled()
  })

  it('asks for and takes a country’s own price in its currency, at the rate the wallet is shown at', async () => {
    const price = { amount: 2.49, currency: 'USD', text: '$2.49' }
    const shown = { currency: 'USD', perInr: 0.0132 }
    m.price.mockResolvedValue({ amount: 2.49, currency: 'USD' })
    m.balance.mockResolvedValue({ balance: 1000, minBalance: 0, currency: 'INR', shown })
    // India's price is not what was shown there.
    expect(await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))).toEqual({
      status: 409,
      body: { error: 'Your free design is used. Designing your page again costs $2.49 from your wallet.', code: 'price_changed', price },
    })
    await (await post(generate, 'generate', { expect: 'paid', price: { amount: 2.49, currency: 'USD' } })).text()
    expect(m.paidBuild).toHaveBeenCalledTimes(1)
    expect(m.paidBuild).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ tenantId: TENANT }), expect.any(Function), pays(2.49, 'USD', 188.64))

    m.balance.mockResolvedValue({ balance: 100, minBalance: 0, currency: 'INR', shown })
    expect(await json(await post(generate, 'generate', { expect: 'paid', price }))).toEqual({
      status: 402,
      body: {
        error: 'Add $1.17 to your wallet to design your page again. A redesign costs $2.49; your wallet has $1.32.',
        code: 'wallet_low',
        balance: { amount: 1.32, currency: 'USD', text: '$1.32' },
        minBalance: { amount: 0, currency: 'USD', text: '$0' },
        needed: { amount: 1.17, currency: 'USD', text: '$1.17' },
        price,
        topUpUrl: '/dashboard/wallet',
      },
    })
  })

  it('takes ₹199 from a store abroad while billing there is off', async () => {
    m.terms.mockResolvedValue({ currency: 'INR', perInr: null, inrRate: 1, set: null })
    await (await post(generate, 'generate', { expect: 'paid', price: { amount: 199, currency: 'INR' } })).text()
    expect(m.paidBuild).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.any(Function), pays(199, 'INR', 199))
    expect(m.setRate).not.toHaveBeenCalled()
    expect(m.fixPrices).not.toHaveBeenCalled()
  })

  it('says so when Claude is unreachable, before any price or wallet', async () => {
    m.aiUp.mockResolvedValue(false)
    const r = await json(await post(generate, 'generate', { expect: 'paid', priceInr: 199 }))
    expect(r.status).toBe(503)
    expect(r.body.code).toBe('ai_unavailable')
    expect(m.balance).not.toHaveBeenCalled()
  })
})

describe('a Showcase without a used free design', () => {
  it('is designed from the ready-made designs: 410, nothing claimed, charged or run', async () => {
    m.session.mockResolvedValue(designed({ free_used_at: null, generated_at: null, spent_inr: 0 }))
    const r = await json(await post(generate, 'generate', {}))
    expect(r).toMatchObject({ status: 410, body: { code: 'design_step' } })
    // one begun before the ready-made designs and never finished has nothing to resume either
    m.session.mockResolvedValue(designed({ status: 'failed', generated_at: null, spent_inr: 12 }))
    expect((await post(generate, 'generate', { expect: 'paid', priceInr: 199 })).status).toBe(410)
    expect(m.claimBuild).not.toHaveBeenCalled()
    expect(m.claimPaidBuild).not.toHaveBeenCalled()
    expect(m.balance).not.toHaveBeenCalled()
    expect(m.paidBuild).not.toHaveBeenCalled()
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

  it('claims a store’s page at the price of a change it showed, in rupees or with its currency', async () => {
    m.session.mockResolvedValue(designed({ product: 'store', plan: { pages: [{ key: 'store:home' }] }, pages: { 'store:home': { order: ['b1'] } } }))
    m.claim.mockResolvedValue({ ok: false, status: 409, error: 'The price changed.', extra: { code: 'price_changed' } })
    expect(await json(await post(regenerate, 'regenerate-page', { page: 'store:home', priceInr: 20 }))).toMatchObject({ status: 409, body: { code: 'price_changed' } })
    expect(m.claim).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'sess-1' }), 5, 20)
    await post(regenerate, 'regenerate-page', { page: 'store:home', price: { amount: 0.25, currency: 'USD' } })
    expect(m.claim).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'sess-1' }), 5, { amount: 0.25, currency: 'USD' })
  })

  it('has no free retry for a Showcase', async () => {
    const r = await json(await post(regenerate, 'regenerate-page', { page: 'showcase:home', retry: true }))
    expect(r).toMatchObject({ status: 410, body: { code: 'design_step' } })
    expect(m.paidBuild).not.toHaveBeenCalled()
  })
})
