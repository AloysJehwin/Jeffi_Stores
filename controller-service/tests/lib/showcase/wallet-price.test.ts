import { beforeEach, describe, expect, it, vi } from 'vitest'

// What a price takes from the rupee ledger: rupees as they are, a country's own price at the rate the wallet is shown at.

const m = vi.hoisted(() => ({ wallet: vi.fn(), terms: vi.fn(), hold: vi.fn() }))
vi.mock('@/lib/payments/wallet', () => ({ getWalletBalance: m.wallet }))
vi.mock('@/lib/billing/price-version', () => ({ holdPriceVersion: m.hold }))
vi.mock('@controller/lib/region/country-prices', () => ({ storeTerms: m.terms }))

import { storeTermsOf, type Money, type TermsInput } from '@jeffi/pricing'
import { holdCharge, rupeeCharge, walletCharge, type WalletCharge } from '@controller/lib/showcase/wallet-price'
import { walletMoney } from '@controller/lib/showcase/price-view'

// A made-up version: 0.012 dollars a rupee with factor 1.1.
const US = { id: 'set-us', country: 'US', currency: 'USD', rate: 0.012, factor: 1.1, rateAsOf: '2026-12-28' }
const terms = (o: Partial<TermsInput> = {}) => storeTermsOf({ india: false, switchOn: true, ticked: ['INR', 'USD'], fixed: null, live: US, subscribed: null, ...o })
const wallet = (o: object = {}) => ({ balance: 1000, minBalance: 0, currency: 'INR', unlimited: false, ...o })
const SHOWN = { currency: 'USD', perInr: 0.0132 }
const RUPEES: Money = { amount: 199, currency: 'INR' }
const DOLLARS: Money = { amount: 2.49, currency: 'USD' }

async function charge(price: Money): Promise<WalletCharge> {
  const c = await walletCharge('t1', price)
  if (!c.ok) throw new Error(c.code)
  return c
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  m.wallet.mockReset().mockResolvedValue(wallet())
  m.terms.mockReset().mockResolvedValue(terms())
  m.hold.mockReset().mockResolvedValue('set-us')
})

describe('walletCharge', () => {
  it('takes a rupee price as it is, whatever the store’s terms', async () => {
    expect(await charge(RUPEES)).toEqual({ ok: true, inr: 199, rate: null, first: null })
    expect(rupeeCharge(199)).toEqual({ ok: true, inr: 199, rate: null, first: null })
    expect(m.terms).not.toHaveBeenCalled()
  })

  it('takes a country’s own price so the balance shown goes down by exactly it', async () => {
    m.wallet.mockResolvedValue(wallet({ shown: SHOWN }))
    const c = await charge(DOLLARS)
    expect(c).toEqual({ ok: true, inr: 188.64, rate: SHOWN, first: null })
    expect([walletMoney(1000, c.rate), walletMoney(1000 - c.inr, c.rate)]).toEqual([{ amount: 13.2, currency: 'USD' }, { amount: 10.71, currency: 'USD' }])

    m.wallet.mockResolvedValue(wallet({ balance: 5000, shown: { currency: 'JPY', perInr: 1.9 } }))
    expect((await charge({ amount: 380, currency: 'JPY' })).inr).toBe(200)
    expect(m.terms).not.toHaveBeenCalled()
  })

  it('reads the rate of the version a store pays before its first payment in its currency', async () => {
    const c = await charge(DOLLARS)
    expect(c).toMatchObject({ inr: 188.64, rate: { currency: 'USD' }, first: { currency: 'USD', setId: 'set-us', country: 'US' } })
    expect(m.hold).not.toHaveBeenCalled()
  })

  it('takes rupees, and no other price, from a store abroad while billing there is off', async () => {
    m.terms.mockResolvedValue(terms({ switchOn: false }))
    expect(await charge(RUPEES)).toEqual(rupeeCharge(199))
    expect(await walletCharge('t1', DOLLARS)).toEqual({ ok: false, code: 'no_price' })
  })

  it('refuses rather than convert on a guess', async () => {
    m.wallet.mockResolvedValue(wallet({ shown: SHOWN }))
    expect(await walletCharge('t1', { amount: 2.49, currency: 'EUR' })).toEqual({ ok: false, code: 'no_price' })
    m.wallet.mockResolvedValue(wallet({ currency: 'USD' }))
    expect(await walletCharge('t1', RUPEES)).toEqual({ ok: false, code: 'no_price' })
    m.wallet.mockResolvedValue(wallet())
    m.terms.mockRejectedValue(new Error('db'))
    expect(await walletCharge('t1', DOLLARS)).toEqual({ ok: false, code: 'wallet_unavailable' })
    m.wallet.mockRejectedValue(new Error('db'))
    expect(await walletCharge('t1', RUPEES)).toEqual({ ok: false, code: 'wallet_unavailable' })
  })
})

describe('holdCharge', () => {
  it('fixes the store’s version and shows its wallet at it, once, before that first payment', async () => {
    expect(await holdCharge('t1', await charge(DOLLARS))).toBe(true)
    expect(m.hold).toHaveBeenCalledTimes(1)
    expect(m.hold).toHaveBeenCalledWith('t1', 'set-us')
  })

  it('has nothing to fix for rupees or a wallet already shown in its currency', async () => {
    expect(await holdCharge('t1', rupeeCharge(199))).toBe(true)
    m.wallet.mockResolvedValue(wallet({ shown: SHOWN }))
    expect(await holdCharge('t1', await charge(DOLLARS))).toBe(true)
    expect(m.hold).not.toHaveBeenCalled()
  })

  it('stops the charge when the wallet can’t be kept in that currency', async () => {
    const c = await charge(DOLLARS)
    m.hold.mockRejectedValue(new Error('wallet: an amount in USD where EUR is due; refused, not converted'))
    expect(await holdCharge('t1', c)).toBe(false)
    m.hold.mockResolvedValue(null)
    expect(await holdCharge('t1', c)).toBe(false)
  })

  it('stops the charge when another version, at another rate, was fixed meanwhile', async () => {
    const c = await charge(DOLLARS)
    m.hold.mockResolvedValue('set-us-new')
    expect(await holdCharge('t1', c)).toBe(false)
  })
})
