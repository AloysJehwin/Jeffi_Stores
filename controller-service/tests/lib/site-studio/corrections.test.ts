import { describe, it, expect, vi, beforeEach } from 'vitest'

// Studio corrections: the week's free one first, the rest charged per correction, and only at the price the owner saw:
// rupees in India and while billing abroad is off, a country's own price in its currency.

const m = vi.hoisted(() => ({
  used: 0,
  poolQuery: vi.fn(async (_sql: string, _params?: unknown[]) => ({ rows: [] })),
  getOwnerTenants: vi.fn(),
  getWalletBalance: vi.fn(),
  setWalletRate: vi.fn(),
  itemPriceFor: vi.fn(),
  storeTerms: vi.fn(),
  fixTenantPrices: vi.fn(),
  draftRegion: vi.fn(),
  site: vi.fn(),
  walletTenant: vi.fn(),
  workspace: vi.fn(),
  runPaidGeneration: vi.fn(),
  funded: vi.fn((_id: string, _budget: number, fn: () => Promise<unknown>) => fn()),
}))

const client = {
  query: vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.startsWith('SELECT used')) return { rows: [{ used: m.used }] }
    if (sql.startsWith('UPDATE')) m.used += Number(params?.[1])
    return { rows: [] }
  }),
  release: vi.fn(),
}

vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ connect: async () => client, query: m.poolQuery }), getOwnerTenants: m.getOwnerTenants }))
vi.mock('@/lib/payments/wallet', () => ({
  getWalletBalance: async (id: string) => m.getWalletBalance(id),
  setWalletRate: m.setWalletRate,
  walletCanPay: async (id: string, amount: number) => {
    const w = await m.getWalletBalance(id)
    return { ok: w.balance - amount >= w.minBalance, balance: w.balance, floor: w.minBalance, unlimited: false, shortInr: Math.max(0, Math.round((amount + w.minBalance - w.balance) * 100) / 100) }
  },
}))
vi.mock('@/lib/ai/paid-generation', () => ({ runPaidGeneration: m.runPaidGeneration }))
vi.mock('@controller/lib/region/item-price', () => ({ itemPriceFor: m.itemPriceFor }))
vi.mock('@controller/lib/region/country-prices', () => ({ storeTerms: m.storeTerms, fixTenantPrices: m.fixTenantPrices }))
vi.mock('@controller/lib/region/draft-region', () => ({ ownerDraftRegion: m.draftRegion }))
vi.mock('@controller/lib/region/showcase-prices', () => ({ showcasePrices: vi.fn() }))
vi.mock('@/lib/showcase/workspace', () => ({ ensureShowcaseWorkspace: m.workspace }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: m.walletTenant }))
vi.mock('@controller/lib/showcase-builder/site', () => ({ sessionShowcase: m.site }))
vi.mock('@controller/lib/showcase-builder/build', () => ({ WALLET_URL: '/dashboard/wallet' }))
vi.mock('@controller/lib/site-studio/funded', () => ({ funded: m.funded }))

import { claimCorrection, runCorrection } from '@controller/lib/site-studio/corrections'
import { CORRECTION_PRICE_INR, CORRECTIONS_FREE_PER_WEEK } from '@controller/lib/site-studio/allowance'

const session = { id: 's1', owner_id: 'o1', product: 'store' } as any
const gaveBack = () => m.poolQuery.mock.calls.filter(c => c[0].includes('used - $2')).map(c => c[1]?.[1])

beforeEach(() => {
  vi.clearAllMocks()
  m.used = 0
  m.getOwnerTenants.mockResolvedValue([{ id: 't1', status: 'active' }])
  m.getWalletBalance.mockReset().mockResolvedValue({ balance: 100, minBalance: 0, currency: 'INR' })
  m.itemPriceFor.mockReset().mockResolvedValue({ amount: CORRECTION_PRICE_INR, currency: 'INR' })
  m.draftRegion.mockReset().mockResolvedValue(null)
  m.setWalletRate.mockReset().mockResolvedValue({ ok: true, moved: 0 })
})

describe('claimCorrection', () => {
  it('is free within the week', async () => {
    const r = await claimCorrection(session, 1, undefined)
    expect(r).toEqual({ ok: true, correction: expect.objectContaining({ free: 1, chargeInr: 0 }) })
    expect(m.used).toBe(1)
    for (const [sql] of client.query.mock.calls) if (sql.includes('site_studio_corrections')) expect(sql).toContain("date_trunc('week'")
  })

  it('charges what the free ones do not cover, only at the price shown', async () => {
    const unseen = await claimCorrection(session, 5, undefined)
    expect(unseen).toMatchObject({ ok: false, status: 409, extra: { code: 'price_changed', chargeInr: 4 * CORRECTION_PRICE_INR } })
    expect(gaveBack()).toEqual([1])

    m.used = 0
    const r = await claimCorrection(session, 5, CORRECTION_PRICE_INR)
    expect(r).toEqual({ ok: true, correction: expect.objectContaining({ free: 1, chargeInr: 4 * CORRECTION_PRICE_INR, tenantId: 't1' }) })
  })

  it('blocks without a wallet or with too little in it', async () => {
    m.used = CORRECTIONS_FREE_PER_WEEK
    m.getOwnerTenants.mockResolvedValue([])
    expect(await claimCorrection(session, 1, CORRECTION_PRICE_INR)).toMatchObject({ ok: false, status: 402, extra: { code: 'wallet_low', topUpUrl: null } })
    m.getOwnerTenants.mockResolvedValue([{ id: 't1', status: 'active' }])
    m.getWalletBalance.mockResolvedValue({ balance: 4, minBalance: 0, currency: 'INR' })
    expect(await claimCorrection(session, 1, CORRECTION_PRICE_INR)).toMatchObject({ ok: false, status: 402, extra: { code: 'wallet_low', neededInr: CORRECTION_PRICE_INR - 4 } })
    m.getWalletBalance.mockRejectedValue(new Error('db down'))
    expect(await claimCorrection(session, 1, CORRECTION_PRICE_INR)).toMatchObject({ ok: false, status: 503, extra: { code: 'wallet_unavailable' } })
  })

  it('asks for the price of the wallet that pays, or of the country a new owner signs up from', async () => {
    m.used = CORRECTIONS_FREE_PER_WEEK
    await claimCorrection(session, 1, undefined)
    expect(m.itemPriceFor).toHaveBeenLastCalledWith('studio_change', { tenantId: 't1' })
    m.getOwnerTenants.mockResolvedValue([{ id: 't2', status: 'provisioning' }])
    m.draftRegion.mockResolvedValue({ country: 'DE' })
    await claimCorrection(session, 1, undefined)
    expect(m.itemPriceFor).toHaveBeenLastCalledWith('studio_change', { tenantId: null, country: 'DE' })

    // A Showcase's own workspace, never the owner's store's; made on the first paid change only.
    m.site.mockResolvedValue({ id: 'site-1' })
    m.walletTenant.mockResolvedValue(null)
    m.workspace.mockResolvedValue('t-show')
    await claimCorrection({ ...session, product: 'showcase' }, 1, undefined)
    expect(m.itemPriceFor).toHaveBeenLastCalledWith('studio_change', { tenantId: null })
    expect(m.workspace).not.toHaveBeenCalled()
    expect(await claimCorrection({ ...session, product: 'showcase' }, 1, CORRECTION_PRICE_INR)).toMatchObject({ ok: true, correction: { tenantId: 't-show', chargeInr: CORRECTION_PRICE_INR } })
  })

  it('takes nothing, and keeps the week’s free one, while the price can’t be read', async () => {
    m.itemPriceFor.mockRejectedValue(new Error('db down'))
    expect(await claimCorrection(session, 5, CORRECTION_PRICE_INR)).toEqual({ ok: false, status: 503, error: expect.stringContaining('could not be checked'), extra: { code: 'wallet_unavailable' } })
    expect(gaveBack()).toEqual([1])
  })

  it('answers India in rupees, with the amount and its currency beside the older fields', async () => {
    m.used = CORRECTIONS_FREE_PER_WEEK
    m.getWalletBalance.mockResolvedValue({ balance: 40, minBalance: 10, currency: 'INR' })
    const inr = (amount: number) => ({ amount, currency: 'INR', text: `₹${amount}` })
    expect(await claimCorrection(session, 5, 20)).toEqual({
      ok: false, status: 402,
      error: expect.stringContaining('This change costs ₹100 from your AI wallet (5 × ₹20). Add ₹70 to your wallet to make it, or come back on Monday.'),
      extra: {
        code: 'wallet_low', topUpUrl: '/dashboard/wallet',
        priceInr: 20, chargeInr: 100, balanceInr: 40, minBalanceInr: 10, neededInr: 70,
        price: inr(20), charge: inr(100), balance: inr(40), minBalance: inr(10), needed: inr(70),
      },
    })
  })

  it('takes a country’s own price at the rate its wallet is shown at, and only the price that was shown', async () => {
    m.used = CORRECTIONS_FREE_PER_WEEK
    const each = { amount: 0.25, currency: 'USD' }
    const usd = (amount: number, text: string) => ({ amount, currency: 'USD', text })
    m.itemPriceFor.mockResolvedValue(each)
    m.getWalletBalance.mockResolvedValue({ balance: 1000, minBalance: 0, currency: 'INR', shown: { currency: 'USD', perInr: 0.0132 } })
    expect(await claimCorrection(session, 5, CORRECTION_PRICE_INR)).toEqual({
      ok: false, status: 409, error: expect.stringContaining('This change costs $1.25 from your AI wallet (5 × $0.25).'),
      extra: { code: 'price_changed', price: usd(0.25, '$0.25'), charge: usd(1.25, '$1.25') },
    })
    // $13.20 less $1.25 is $11.95, which is ₹905.30 of the ledger.
    expect(await claimCorrection(session, 5, each)).toMatchObject({ ok: true, correction: { free: 0, chargeInr: 94.7, tenantId: 't1', own: { charge: { amount: 1.25, currency: 'USD' }, rate: { currency: 'USD', perInr: 0.0132 } } } })

    m.getWalletBalance.mockResolvedValue({ balance: 40, minBalance: 0, currency: 'INR', shown: { currency: 'USD', perInr: 0.0132 } })
    expect(await claimCorrection(session, 5, each)).toEqual({
      ok: false, status: 402, error: expect.stringContaining('Add $0.72 to your wallet to make it'),
      extra: { code: 'wallet_low', topUpUrl: '/dashboard/wallet', price: usd(0.25, '$0.25'), charge: usd(1.25, '$1.25'), balance: usd(0.53, '$0.53'), needed: usd(0.72, '$0.72'), minBalance: usd(0, '$0') },
    })
  })

  it('takes rupees from a store abroad while billing there is off', async () => {
    m.used = CORRECTIONS_FREE_PER_WEEK
    m.storeTerms.mockResolvedValue({ currency: 'INR', perInr: null, inrRate: 1, set: null })
    const r = await claimCorrection(session, 1, { amount: CORRECTION_PRICE_INR, currency: 'INR' })
    expect(r).toEqual({ ok: true, correction: { sessionId: 's1', ownerId: 'o1', free: 0, chargeInr: CORRECTION_PRICE_INR, tenantId: 't1' } })
    expect(m.setWalletRate).not.toHaveBeenCalled()
    expect(m.fixTenantPrices).not.toHaveBeenCalled()
  })
})

describe('runCorrection', () => {
  it('runs free ones platform-funded and paid ones as a flat wallet charge', async () => {
    await runCorrection({ sessionId: 's1', ownerId: 'o1', free: 1, chargeInr: 0, tenantId: null }, 25, 'x', async () => 'ok')
    expect(m.funded).toHaveBeenCalled()
    m.runPaidGeneration.mockResolvedValue({ result: 'ok', chargedInr: 30, costInr: 1 })
    const r = await runCorrection({ sessionId: 's1', ownerId: 'o1', free: 2, chargeInr: 30, tenantId: 't1' }, 60, 'x', async () => 'ok')
    expect(r).toEqual({ result: 'ok', chargedInr: 30, charged: { amount: 30, currency: 'INR', text: '₹30' } })
    expect(m.runPaidGeneration.mock.calls[0][0]).toMatchObject({ tenantId: 't1', capInr: 30, flat: { budgetInr: 60 } })
  })

  it('says what was taken, or missing, in the currency the owner saw', async () => {
    const paid = { sessionId: 's1', ownerId: 'o1', free: 0, chargeInr: 94.7, tenantId: 't1', own: { charge: { amount: 1.25, currency: 'USD' }, rate: { currency: 'USD', perInr: 0.0132 } } }
    m.runPaidGeneration.mockResolvedValueOnce({ result: 'ok', chargedInr: 94.7, costInr: 1 })
    expect(await runCorrection(paid, 60, 'x', async () => 'ok')).toEqual({ result: 'ok', charged: { amount: 1.25, currency: 'USD', text: '$1.25' } })
    expect(m.runPaidGeneration.mock.calls[0][0]).toMatchObject({ capInr: 94.7 })

    m.runPaidGeneration.mockRejectedValueOnce(Object.assign(new Error('Your AI wallet needs ₹84.70 more: this costs ₹94.7.'), { name: 'PaidGenerationError', code: 'wallet_low', balanceInr: 10, neededInr: 84.7 }))
    await expect(runCorrection(paid, 60, 'x', async () => 'ok')).rejects.toThrow('Your AI wallet needs $1.12 more: this costs $1.25.')
  })

  it('gives the free ones back when the work fails', async () => {
    await expect(runCorrection({ sessionId: 's1', ownerId: 'o1', free: 2, chargeInr: 0, tenantId: null }, 25, 'x', async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(gaveBack()).toEqual([2])
  })
})
