// @vitest-environment node
import { describe, expect, it } from 'vitest'

// How a page drawn now reads a business's description: the kind first (themes/showcase/trades.ts), then the trade's
// words. Ninety-six typical descriptions read their trade, and the words that took one trade for another (a bar, a
// market, a studio, fish, books and gifts, grooming, sports, designing) no longer do.

import { tradeOf } from '@/lib/showcase/words'
import { kindInWords, kindOfBusiness } from '@/lib/site/themes/showcase/trades'
import { DESCRIPTIONS } from '../fixtures/showcase-trade-descriptions'

describe('the trade of a page drawn now', () => {
  it('is right for each of ninety-six typical descriptions', () => {
    expect(DESCRIPTIONS).toHaveLength(96)
    expect(DESCRIPTIONS.filter(([d, t]) => tradeOf(d, null, true) !== t).map(([d]) => d)).toEqual([])
  })

  it('takes no word for another trade', () => {
    const kind = (d: string) => kindInWords(d)?.id ?? null
    expect([tradeOf('Steel bars and cement dealer', null, true), kind('Steel bars and cement dealer')]).toEqual(['shop', 'hardware'])
    expect([tradeOf('Share market training', null, true), kind('Share market training')]).toEqual(['teaching', 'tuition'])
    expect([tradeOf('Bar bending works', null, true), kind('Bar bending works')]).toEqual(['repair', 'homeservice'])
    expect([tradeOf('Tattoo studio', null, true), kind('Tattoo studio')]).toEqual(['beauty', null])
    expect(kind('Recording studio')).toBeNull()
    expect(tradeOf('Recording studio', null, true)).not.toBe('events')
    for (const d of ['Toy shop', 'Book shop', 'Gift shop']) expect([tradeOf(d, null, true), kind(d)], d).toEqual(['shop', 'gifts'])
    expect([tradeOf('Pet grooming', null, true), kind('Pet grooming')]).toEqual(['health', 'vet'])
    expect([tradeOf('Sports shop', null, true), kind('Sports shop')]).toEqual(['shop', null])
    expect([tradeOf('Fashion designing institute', null, true), kind('Fashion designing institute')]).toEqual(['teaching', 'tuition'])
    expect(kind('Aquarium and fish shop')).toBe('vet')
    expect(kind('Tailoring classes')).toBe('tuition')
    expect(kind('Interior designer')).toBe('furniture')
    expect(kind('Bar')).toBe('restaurant')
  })

  it('still knows the kinds those words were for', () => {
    for (const [d, k] of [['Bar and restaurant', 'restaurant'], ['Fish market', 'grocery'], ['Photo studio', 'photo'], ["Men's grooming", 'barber'], ['Sports club', 'gym'], ['Fashion boutique', 'boutique'], ['Tailor', 'tailor'], ['Printing press', 'printing'], ['Furniture and interiors', 'furniture']] as const)
      expect(kindInWords(d)?.id, d).toBe(k)
    expect(kindOfBusiness({ google: ['book_store'] }).id).toBe('gifts')
  })
})
