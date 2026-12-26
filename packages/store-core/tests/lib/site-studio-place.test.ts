import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))

import { cardSystem, sectionSystem } from '@/lib/site/studio/prompts'
import { cleanAnswers } from '@/lib/site/studio/brief'
import { onePage, placeOf, withCountry } from '@/lib/site/studio/place'

// A studio site names where its store sells: India's prompts word for word, any other country by name.

const d = { name: 'D', layoutFeel: '', theme: { primary: '#000', accent: '#000', neutral: '#000', fontDisplay: 'A', fontBody: 'B', radius: 'md' } } as never

describe('studio place', () => {
  it("keeps India's prompts as they were", () => {
    expect(sectionSystem('home', d)).toContain('You write ONE section of a page of an Indian online store as a React component')
    expect(sectionSystem('home', d)).toContain('Copy: Indian English, specific to this store')
    expect(sectionSystem('home', d, {})).toBe(sectionSystem('home', d))
    expect(cardSystem(d)).toContain('You design the product card of an Indian online store:')
    expect(sectionSystem('showcase', d)).toContain('of the one-page website of an Indian business or professional as')
    expect(onePage(placeOf(null), true)).toBe("the one page of an Indian business's website")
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
