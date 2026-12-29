import { describe, it, expect } from 'vitest'
import { groupSimilar, guessArea, overlap, rankBySimilarity, words } from '@controller/lib/owner-support/incidents/similar'

const sorted = (s: Iterable<string>) => [...s].sort()

describe('words', () => {
  it('keeps the words that name a problem', () => {
    expect(sorted(words('Hi team, my CHECKOUT page is not working since 2 days!! Payments failing 404'))).toEqual(['checkout', 'days', 'failing', 'page', 'payment'])
  })

  it('keeps Indic words whole, with their vowel signs', () => {
    expect(sorted(words('चेकआउट काम नहीं कर रहा'))).toEqual(sorted(['चेकआउट', 'काम', 'नहीं', 'रहा']))
    expect(sorted(words('பணம் வரவில்லை'))).toEqual(sorted(['பணம்', 'வரவில்லை']))
  })
})

describe('overlap', () => {
  it('measures the shared words against the smaller set', () => {
    expect(overlap(new Set(['a', 'b']), new Set(['a', 'b', 'c', 'd']))).toBe(1)
    expect(overlap(new Set(['a', 'x']), new Set(['a', 'b', 'c']))).toBe(0.5)
    expect(overlap(new Set(), new Set(['a']))).toBe(0)
  })
})

describe('groupSimilar', () => {
  const p1 = { person: 'p1', text: 'Checkout page shows payment error' }
  const p2 = { person: 'p2', text: 'payment error on the checkout page again' }
  const p3 = { person: 'p3', text: 'How do I change my store logo?' }

  it('groups different people who wrote about the same thing', () => {
    const out = groupSimilar([p1, p2, p3])
    expect(out).toHaveLength(1)
    expect(out[0]).toEqual({ items: [p1, p2], people: 2, common: ['checkout', 'error', 'page', 'payment'] })
  })

  it('never counts one person twice', () => {
    expect(groupSimilar([p1, { person: 'p1', text: 'checkout page payment error still' }])).toEqual([])
  })

  it('needs two shared words', () => {
    expect(groupSimilar([{ person: 'a', text: 'checkout broken' }, { person: 'b', text: 'checkout fine today wonderful' }])).toEqual([])
  })

  it('puts the biggest group first', () => {
    const logo = [
      { person: 'x', text: 'store logo upload fails' },
      { person: 'y', text: 'logo upload fails again' },
      { person: 'z', text: 'cannot upload logo, fails' },
    ]
    expect(groupSimilar([p1, p2, ...logo]).map(g => g.people)).toEqual([3, 2])
  })
})

describe('rankBySimilarity', () => {
  it('ranks by shared words and leaves the unrelated out', () => {
    const list = [
      { id: 'a', t: 'Logo upload' },
      { id: 'b', t: 'Checkout payment error' },
      { id: 'c', t: 'checkout slow' },
    ]
    expect(rankBySimilarity('payment error at checkout', list, x => x.t).map(x => x.id)).toEqual(['b', 'c'])
  })
})

describe('guessArea', () => {
  it('names the area only when the words point to one', () => {
    expect(guessArea('My orders are not delivered since Monday')).toBe('orders')
    expect(guessArea('Payments failing, UPI shows an error')).toBe('payments')
    expect(guessArea('The WhatsApp OTP never arrives')).toBe('messages')
    expect(guessArea('Checkout fails when I place an order')).toBeNull()
    expect(guessArea('It is not working, please help')).toBeNull()
    expect(guessArea('')).toBeNull()
  })
})
