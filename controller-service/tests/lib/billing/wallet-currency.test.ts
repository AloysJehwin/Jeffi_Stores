import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ fix: vi.fn(), rate: vi.fn() }))
vi.mock('@/lib/payments/wallet', () => ({ setWalletRate: m.rate }))
vi.mock('@controller/lib/region/country-prices', () => ({ fixTenantPrices: m.fix }))

import { storeTermsOf, type TermsInput, type TermsSet } from '@jeffi/pricing'
import type { TenantWallet } from '@/lib/payments/wallet'
import { holdWalletRate, niceUp, shownWallet, topupChoices, walletRateOf } from '@controller/lib/billing/wallet-currency'

// Made-up versions: 0.012 dollars a rupee with factor 1.1, and a German one.
const US: TermsSet = { id: 'set-us', country: 'US', currency: 'USD', rate: 0.012, factor: 1.1, rateAsOf: '2026-12-28' }
const DE: TermsSet = { id: 'set-de', country: 'DE', currency: 'EUR', rate: 0.0102, factor: 1.1, rateAsOf: '2026-12-28' }
const terms = (o: Partial<TermsInput> = {}) => storeTermsOf({ india: false, switchOn: true, ticked: ['INR', 'USD', 'EUR'], fixed: null, live: US, subscribed: null, ...o })
const row = (amount: string, own: { currency: string; minor: string } | null = null) =>
  ({ entry_type: 'debit' as const, category: null, amount, currency: own?.currency ?? null, amount_minor: own?.minor ?? null, order_ref: null, awb: null, note: null, occurred_at: '2026-12-29T10:00:00Z' })

beforeEach(() => {
  m.fix.mockReset().mockResolvedValue('set-us')
  m.rate.mockReset().mockResolvedValue({ ok: true, moved: 0 })
})

describe('walletRateOf', () => {
  it("is the rate of the version a store pays in its own currency, and none in rupees", () => {
    expect(walletRateOf(terms())).toEqual({ currency: 'USD', perInr: 0.012 * 1.1, setId: 'set-us', country: 'US', rateAsOf: '2026-12-28', inrRate: 1 / 0.012 })
    expect(walletRateOf(terms({ live: DE }))).toMatchObject({ currency: 'EUR', setId: 'set-de', country: 'DE' })
    expect(walletRateOf(terms({ switchOn: false }))).toBeNull()
    expect(walletRateOf(terms({ ticked: ['INR'] }))).toBeNull()
    expect(walletRateOf(terms({ india: true }))).toBeNull()
    expect(walletRateOf(terms({ subscribed: 'INR' }))).toBeNull()
  })

  it('keeps showing a wallet in its currency once that currency is no longer ticked', () => {
    expect(walletRateOf(terms({ ticked: ['INR'], fixed: US, subscribed: 'USD' }))).toMatchObject({ currency: 'USD', setId: 'set-us' })
  })
})

describe('top-up choices', () => {
  it('rounds up to 1, 2, 2.5 or 5 times a power of ten', () => {
    expect([0.3, 1, 6.6, 13.2, 22, 33, 66, 1000, 1800].map(niceUp)).toEqual([0.5, 1, 10, 20, 25, 50, 100, 1000, 2000])
  })

  it("offers the rupee choices at the store's rate, round, and ₹100 at its rate as the least", () => {
    expect(topupChoices({ currency: 'USD', perInr: 0.0132 })).toEqual({ currency: 'USD', min: 2, amounts: [10, 20, 50, 100] })
    expect(topupChoices({ currency: 'EUR', perInr: 0.01122 })).toEqual({ currency: 'EUR', min: 2, amounts: [10, 20, 50, 100] })
    expect(topupChoices({ currency: 'JPY', perInr: 1.8 })).toEqual({ currency: 'JPY', min: 180, amounts: [1000, 2000, 5000, 10000] })
  })
})

describe('holdWalletRate', () => {
  it("fixes the store's version and shows its wallet at that version's rate", async () => {
    const r = walletRateOf(terms())!
    await holdWalletRate('t1', r)
    expect(m.fix).toHaveBeenCalledWith('t1', 'US', null, 'set-us')
    expect(m.rate).toHaveBeenCalledWith('t1', r, { first: true })
  })

  it('stops the payment when the wallet cannot be shown in that currency', async () => {
    m.rate.mockResolvedValue({ ok: false, error: 'wallet: an amount in USD where EUR is due; refused, not converted' })
    await expect(holdWalletRate('t1', walletRateOf(terms())!)).rejects.toThrow('where EUR is due')
  })
})

describe('shownWallet', () => {
  const ledger = [row('757.58', { currency: 'USD', minor: '1000' }), row('-2.5'), row('-378.03', { currency: 'USD', minor: '-499' })]

  it('shows a wallet in its own currency: exact cents for its rows, the rest at its rate', () => {
    const w: TenantWallet = { balance: 377.05, minBalance: 100, currency: 'INR', unlimited: false, ledger, shown: { currency: 'USD', perInr: 0.0132 } }
    const s = shownWallet(w)
    expect(s).toMatchObject({ balance: 4.98, minBalance: 1.32, currency: 'USD', own: { currency: 'USD', min: 2, amounts: [10, 20, 50, 100] } })
    expect(s.ledger.map(e => e.amount)).toEqual([10, -0.03, -4.99])
  })

  it('converts a row made in another currency at the rate rather than reading its cents as these', () => {
    const w: TenantWallet = { balance: 0, minBalance: 100, currency: 'INR', unlimited: false, ledger: [row('-10', { currency: 'EUR', minor: '-11' })], shown: { currency: 'USD', perInr: 0.0132 } }
    expect(shownWallet(w).ledger[0].amount).toBe(-0.13)
  })

  it('leaves a rupee wallet as stored', () => {
    const w: TenantWallet = { balance: 1250.5, minBalance: 100, currency: 'INR', unlimited: false, ledger: [row('1000'), row('-12.5')] }
    expect(shownWallet(w)).toEqual({ balance: 1250.5, minBalance: 100, currency: 'INR', own: null, ledger: [{ ...row('1000'), amount: 1000 }, { ...row('-12.5'), amount: -12.5 }] })
  })
})
