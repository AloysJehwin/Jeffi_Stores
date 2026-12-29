import { describe, expect, it } from 'vitest'
import { chargedFields, inOwnCurrency, inrField, moneyToAdd, priceFields, priceWords, seenPrice, walletFields, walletMoney } from '@controller/lib/showcase/price-view'

// Prices in the server's answers: a field named …Inr carries rupees or is left out, every price has its currency and text.

const RATE = { currency: 'USD', perInr: 0.0132 }
const rupees = (amount: number) => ({ amount, currency: 'INR', text: `₹${amount}` })
const dollars = (amount: number, text = `$${amount}`) => ({ amount, currency: 'USD', text })
const india = { amount: 199, currency: 'INR' }
const own = { amount: 2.49, currency: 'USD' }

describe('the fields of an answer', () => {
  it('are rupees under both names in India', () => {
    expect(priceFields(india)).toEqual({ priceInr: 199, price: rupees(199) })
    expect(walletFields({ balance: 40, shortInr: 159 }, null)).toEqual({ balanceInr: 40, neededInr: 159, balance: rupees(40), needed: rupees(159) })
    expect(chargedFields(india, 199)).toEqual({ chargedInr: 199, charged: rupees(199) })
    expect(chargedFields(india, 0)).toEqual({ chargedInr: 0, charged: rupees(0) })
  })

  it('leave the rupee names out in another currency, and say what was shown', () => {
    expect(priceFields(own)).toEqual({ price: dollars(2.49) })
    expect(walletFields({ balance: 100, shortInr: 88.64 }, RATE)).toEqual({ balance: dollars(1.32), needed: dollars(1.17) })
    expect(chargedFields(own, 188.64)).toEqual({ charged: dollars(2.49) })
    expect(chargedFields(own, 0)).toEqual({ charged: dollars(0) })
    // A field that is always a number keeps India's price, never the dollars.
    expect(inrField('showcase_redesign', own)).toBe(199)
    expect(inrField('showcase_redesign', { amount: 150, currency: 'INR' })).toBe(150)
  })
})

describe('the wallet as its owner sees it', () => {
  it('shows its rupees at its rate and asks for a shortfall rounded up', () => {
    expect(walletMoney(811.36, RATE)).toEqual({ amount: 10.71, currency: 'USD' })
    expect(walletMoney(811.36, null)).toEqual({ amount: 811.36, currency: 'INR' })
    expect(moneyToAdd(88.64, RATE)).toEqual({ amount: 1.17, currency: 'USD' })
    // What the ledger takes for $2.49 is never asked for as $2.50.
    expect(moneyToAdd(188.64, RATE)).toEqual(own)
    expect(moneyToAdd(0, RATE)).toEqual({ amount: 0, currency: 'USD' })
  })

  it('has its refusal said in the price’s currency; a rupee refusal and any other error stay as they are', () => {
    const refusal = () => Object.assign(new Error('Your AI wallet needs ₹88.64 more.'), { name: 'PaidGenerationError', code: 'wallet_low', balanceInr: 100, neededInr: 88.64, body: () => ({ neededInr: 88.64 }) as object })
    const message = 'Your AI wallet needs $1.17 more: this costs $2.49.'
    const said = inOwnCurrency(refusal(), own, RATE)
    expect(said.message).toBe(message)
    expect(said.body()).toEqual({ error: message, code: 'wallet_low', price: dollars(2.49), balance: dollars(1.32), needed: dollars(1.17) })
    expect(inOwnCurrency(refusal(), india, null).body()).toEqual({ neededInr: 88.64 })
    const other = new Error('timeout')
    expect(inOwnCurrency(other, own, RATE)).toBe(other)
    expect(other.message).toBe('timeout')
  })
})

describe('seenPrice', () => {
  it('reads a price with its currency, and a bare number as rupees', () => {
    expect(seenPrice(199)).toEqual(india)
    expect(seenPrice('199')).toEqual(india)
    expect(seenPrice({ amount: 2.49, currency: 'usd', text: '$2.49' })).toEqual(own)
    for (const junk of [null, undefined, '', 'free', -1, NaN, {}, { amount: 5 }, { amount: 5, currency: 'dollars' }]) expect(seenPrice(junk)).toBeNull()
  })
})

describe('priceWords', () => {
  it('writes rupees as the messages always did, and another currency its own way', () => {
    expect([199, 1234.5, -5].map(amount => priceWords({ amount, currency: 'INR' }))).toEqual(['₹199', '₹1,234.5', '-₹5'])
    expect(priceWords(own)).toBe('$2.49')
    expect(priceWords({ amount: 3, currency: 'USD' })).toBe('$3')
  })
})
