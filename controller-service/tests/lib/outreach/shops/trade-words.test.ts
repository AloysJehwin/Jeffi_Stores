// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { callValues } from '@controller/lib/outreach/shops/call-values'
import { TRADES } from '@controller/lib/outreach/shops/model'
import { tradeFromWords } from '@controller/lib/outreach/shops/trade-words'

describe('the trade, from words somebody typed or said', () => {
  it.each([
    ['Textiles', 'clothes'], ['kids wear and toys', 'clothes'], ['Ready made garments', 'clothes'], ['Footwear shop', 'shoes'], ['Leather bags', 'shoes'],
    ['Gold covering', 'jewellery'], ['Cosmetics', 'beauty'], ['Stationery', 'books'], ['Musical instruments', 'music'], ['Cycle store', 'sports'],
    ['Baby products', 'baby'], ['Aquarium', 'pets'], ['Two wheeler spares', 'auto'], ['Plant nursery', 'garden'], ['Sweets and snacks', 'food'],
    ['Electricals', 'hardware'], ['Mobile accessories', 'electronics'], ['Home appliances', 'electronics'], ['Furniture', 'home'], ['Steel vessels', 'home'],
    ['Kirana store', 'grocery'], ['Super Market', 'grocery'], ['Fancy store', 'gifts'], ['Handicrafts', 'gifts'],
  ])('%s: %s', (text, trade) => {
    expect(tradeFromWords(text)).toBe(trade)
  })

  it('asks the first text that tells: the trade before the things, the name last', () => {
    expect(tradeFromWords('Retail', 'Cotton saree', 'Sri Lakshmi Hardware')).toBe('clothes')
    expect(tradeFromWords(null, undefined, '', 'Sri Lakshmi Hardware')).toBe('hardware')
  })

  it('guesses nothing', () => {
    expect(tradeFromWords('Shop', 'Sri Murugan Enterprises')).toBeNull()
    expect(tradeFromWords()).toBeNull()
    // Part of a word is no word.
    expect(tradeFromWords('Partner agency', 'Smartsys', 'Teaching centre')).toBeNull()
  })

  it('reads back every trade the shop list hands to a call', () => {
    for (const trade of TRADES) {
      const { category } = callValues({ trade } as Parameters<typeof callValues>[0])
      expect(tradeFromWords(category), `${trade}: ${category}`).toBe(trade)
    }
  })
})
