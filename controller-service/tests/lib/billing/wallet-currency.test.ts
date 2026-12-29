import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ pay: vi.fn(), terms: vi.fn(), wallet: vi.fn() }))
vi.mock('@/lib/payments/wallet', () => ({ getTenantWallet: m.wallet }))
vi.mock('@controller/lib/region/country-prices', () => ({ storeTerms: m.terms }))
vi.mock('@controller/lib/region/intl-billing', () => ({ platformPay: m.pay }))

import { storeTermsOf, type TermsInput, type TermsSet } from '@jeffi/pricing'
import type { TenantWallet } from '@/lib/payments/wallet'
import { niceUp, ownerWallet, pageRate, shownInr, shownWallet, topupChoices, topupTerms, walletRateOf } from '@controller/lib/billing/wallet-currency'

// Made-up versions: 0.012 dollars a rupee with factor 1.1, and a German one.
const US: TermsSet = { id: 'set-us', country: 'US', currency: 'USD', rate: 0.012, factor: 1.1, rateAsOf: '2026-12-28' }
const DE: TermsSet = { id: 'set-de', country: 'DE', currency: 'EUR', rate: 0.0102, factor: 1.1, rateAsOf: '2026-12-28' }
const terms = (o: Partial<TermsInput> = {}) => storeTermsOf({ india: false, switchOn: true, ticked: ['INR', 'USD', 'EUR'], fixed: null, live: US, subscribed: null, ...o })
const row = (amount: string, own: { currency: string; minor: string } | null = null) =>
  ({ entry_type: 'debit' as const, category: null, amount, currency: own?.currency ?? null, amount_minor: own?.minor ?? null, order_ref: null, awb: null, note: null, occurred_at: '2026-12-29T10:00:00Z' })

beforeEach(() => {
  m.pay.mockReset().mockResolvedValue('card')
  m.terms.mockReset().mockResolvedValue(terms())
  m.wallet.mockReset()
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

describe('topupTerms', () => {
  it("is the store's own rate paying by card in its currency, and none in India or while asking", async () => {
    expect(await topupTerms('t1')).toMatchObject({ pay: 'card', own: { currency: 'USD', setId: 'set-us' } })
    m.terms.mockResolvedValue(terms({ ticked: ['INR'] }))
    expect(await topupTerms('t1')).toMatchObject({ pay: 'card', own: null })
    for (const pay of ['india', 'ask']) {
      m.pay.mockResolvedValue(pay)
      expect(await topupTerms('t1')).toEqual({ pay, terms: null, own: null })
    }
    expect(m.terms).toHaveBeenCalledTimes(2)
  })
})

describe("the owner's pages", () => {
  const bare: TenantWallet = { balance: 0, minBalance: 0, currency: 'INR', unlimited: false, ledger: [] }
  const dollars = { currency: 'USD', perInr: 0.0132 }

  it("show a wallet paying by card at its top-ups' rate, a wallet without one too, and else at its stored rate", () => {
    const own = walletRateOf(terms())!
    expect(pageRate(bare, { pay: 'card', own })).toBe(own)
    expect(pageRate({ ...bare, shown: dollars }, { pay: 'card', own: null })).toBeNull()
    expect(pageRate({ ...bare, shown: dollars }, { pay: 'ask', own: null })).toBe(dollars)
    expect(pageRate(bare, { pay: 'india', own: null })).toBeNull()
  })

  it('read the wallet in the currency its top-ups are charged in, keeping its rupees beside', async () => {
    m.wallet.mockResolvedValue({ ...bare, balance: 757.58, minBalance: 100 })
    const usd = await ownerWallet('t1')
    expect(usd).toMatchObject({ pay: 'card', currency: 'USD', balance: 10, minBalance: 1.32, own: { currency: 'USD', min: 2 }, inr: { balance: 757.58, minBalance: 100 } })
    expect(usd.rate).toMatchObject({ currency: 'USD' })
    // Another rupee amount (a credit to the wallet) reads as the balance does.
    expect(shownInr(757.58, usd.rate)).toBe(10)
    expect(m.wallet).toHaveBeenCalledWith('t1', 0)
    m.pay.mockResolvedValue('india')
    expect(await ownerWallet('t1', 100)).toMatchObject({ pay: 'india', currency: 'INR', balance: 757.58, own: null, rate: null })
    expect(shownInr(757.58, null)).toBe(757.58)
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

  it('shows a wallet at the rate it is given instead of its stored one', () => {
    const w: TenantWallet = { balance: 757.58, minBalance: 0, currency: 'INR', unlimited: false, ledger: [], shown: { currency: 'USD', perInr: 0.0132 } }
    expect(shownWallet(w, null)).toMatchObject({ balance: 757.58, currency: 'INR', own: null })
    expect(shownWallet({ ...w, shown: undefined }, { currency: 'USD', perInr: 0.0132 })).toMatchObject({ balance: 10, currency: 'USD' })
  })

  it('leaves a rupee wallet as stored', () => {
    const w: TenantWallet = { balance: 1250.5, minBalance: 100, currency: 'INR', unlimited: false, ledger: [row('1000'), row('-12.5')] }
    expect(shownWallet(w)).toEqual({ balance: 1250.5, minBalance: 100, currency: 'INR', own: null, ledger: [{ ...row('1000'), amount: 1000 }, { ...row('-12.5'), amount: -12.5 }] })
  })
})
