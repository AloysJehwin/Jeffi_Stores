import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))

import { cardSystem, sectionSystem } from '@/lib/site/studio/prompts'
import { cleanAnswers } from '@/lib/site/studio/brief'
import { cleanFacts, factPhrases, factStats, isFactLabel, OTHER_SOURCE } from '@/lib/site/studio/facts'
import { onePage, placeOf, withCountry, wordsIn } from '@/lib/site/studio/place'

// A studio site names where its store sells: India's prompts word for word, any other country by name.

const d = { name: 'D', layoutFeel: '', theme: { primary: '#000', accent: '#000', neutral: '#000', fontDisplay: 'A', fontBody: 'B', radius: 'md' } } as never

describe('studio place', () => {
  it("keeps India's prompts as they were", () => {
    expect(sectionSystem('home', d)).toContain('You write ONE section of a page of an Indian online store as a React component')
    expect(sectionSystem('home', d)).toContain('Copy: Indian English, specific to this store')
    expect(sectionSystem('home', d, {})).toBe(sectionSystem('home', d))
    expect(cardSystem(d)).toContain('You design the product card of an Indian online store:')
    expect(sectionSystem('showcase', d)).toContain('of the one-page website of an Indian business or professional as')
    expect(onePage(placeOf(null))).toBe("one page of an Indian online store's website")
  })

  it("names a store's country outside India", () => {
    const de = { country: 'DE' }
    expect(sectionSystem('home', d, de)).toContain('of a page of an online store in Germany as a React component')
    expect(sectionSystem('home', d, de)).toContain('Copy: English, specific to this store')
    expect(sectionSystem('home', d, de)).not.toMatch(/India/)
    expect(sectionSystem('home', d, { country: 'GB' })).toContain('Copy: British English,')
    expect(cardSystem(d, de)).toContain('the product card of an online store in Germany:')
    expect(sectionSystem('showcase', d, de)).toContain('of a business or professional in Germany as')
  })

  it("writes a Showcase in the site's own language, English where it has none", () => {
    expect(wordsIn(null)).toBe('Indian English')
    expect(wordsIn({ language: 'ta' })).toMatch(/^every word in Tamil, in its own script/)
    expect(sectionSystem('showcase', d)).toContain('Copy: Indian English, specific to this business')
    const tamil = sectionSystem('showcase', d, { language: 'ta' })
    expect(tamil).toContain('Copy: every word in Tamil')
    expect(tamil).not.toContain('Indian English')
  })

  it("words the listing's numbers in the site's language and knows them again", () => {
    const f = { rating: 4.4, reviewCount: 500, yearsRunning: 50, city: 'Tirunelveli' }
    expect(factPhrases(f)).toEqual(['4.4★ on Google', '500 Google reviews', '50+ years in Tirunelveli'])
    for (const l of ['hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa']) {
      const stats = factStats(f, l)
      expect(stats.map(s => s.value)).toEqual(['4.4★', '500', '50+'])
      for (const s of [...stats, ...factStats({ yearsRunning: 50 }, l)]) {
        expect({ l, label: s.label, english: /\b(on|reviews?|years?|in)\b/i.test(s.label), known: isFactLabel(s.label) }).toEqual({ l, label: s.label, english: false, known: true })
      }
    }
    expect(['Happy customers', 'Branches', 'years', ''].filter(isFactLabel)).toEqual([])
  })

  it('names the place a rating was given as it is written, and none it cannot name', () => {
    expect(cleanFacts({ rating: 4.5, reviewCount: 40, source: 'Just Dial' })).toMatchObject({ source: 'Justdial' })
    expect(cleanFacts({ rating: 4.5, source: 'google maps' })?.source).toBeUndefined()
    expect(factPhrases(cleanFacts({ rating: 4.5, reviewCount: 40, source: 'the local guide' }))).toEqual(['4.5★ rating', '40 reviews'])
    for (const l of ['hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa']) {
      for (const s of factStats({ rating: 4.5, reviewCount: 40, source: OTHER_SOURCE }, l)) {
        expect({ l, words: /google|\b(rating|reviews?)\b/i.test(s.label), known: isFactLabel(s.label) }).toEqual({ l, words: false, known: true })
      }
    }
  })

  it('offers a store abroad parts described without Indian words', () => {
    const INDIAN = /pin ?code|\bGST|\bUPI\b|\bCOD\b|cash on delivery|\bIndia/i
    for (const page of ['home', 'product', 'cart', 'checkout', 'products', 'header', 'footer', 'card'] as const) {
      expect({ page, word: INDIAN.exec(sectionSystem(page, d, { country: 'DE' }))?.[0] }).toEqual({ page, word: undefined })
    }
    expect(sectionSystem('product', d)).toContain('Pincode delivery check;')
    expect(sectionSystem('checkout', d)).toContain('(subtotal, GST, coupon, delivery, COD fee, total)')
  })

  it('keeps a country only outside India, and fills it from the store', () => {
    expect(cleanAnswers({ sell: 'tea', country: 'de' }).country).toBe('DE')
    expect('country' in cleanAnswers({ sell: 'tea', country: 'IN' })).toBe(false)
    expect('country' in cleanAnswers({ sell: 'tea', country: 'Germany' })).toBe(false)
    const b: { storeName: string; country?: string } = { storeName: 'S' }
    expect(withCountry(b, 'IN')).toBe(b)
    expect(withCountry(b, 'DE')).toEqual({ storeName: 'S', country: 'DE' })
    expect(withCountry({ country: 'AT' }, 'DE')).toEqual({ country: 'AT' })
  })
})
