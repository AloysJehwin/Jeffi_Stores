import { describe, it, expect } from 'vitest'
import { getTranslator } from '@jeffi/i18n/load'
import { headlineIn, isOwnHeadline } from '@/lib/campaigns/headlines'

// Names the message and what goes into it.
const said = (headline: string, values = {}) => headlineIn(headline, ((key: string, vars: object) => [key, vars]) as never, values)

describe('headlines', () => {
  it('takes a price apart from its product, with "from" and the pack it is for', () => {
    expect(said('Drill is now ₹1,299')).toEqual(['headline.priceDrop', { product: 'Drill', price: '₹1,299' }])
    expect(said('Tee is now from €19.90')).toEqual(['headline.priceDropFrom', { product: 'Tee', price: '€19.90' }])
    expect(said('Nails is now ₹236 / box')).toEqual(['headline.priceDrop', { product: 'Nails', price: '₹236 / box' }])
    expect(said('Nails is now from ₹60 / pair', { product: 'Nägel' })).toEqual(['headline.priceDropFrom', { product: 'Nägel', price: '₹60 / pair' }])
  })

  it("leaves the store's own words alone", () => {
    for (const own of ['Big sale', 'Drill is now cheaper', 'Drill is now from the new range']) {
      expect(isOwnHeadline(own)).toBe(false)
      expect(said(own)).toBeUndefined()
    }
  })

  it('says it in the words of the catalogue', async () => {
    const t = await getTranslator('en', 'messaging')
    for (const line of ['Drill is now ₹1,299', 'Tee is now from €19.90', 'Nails is now from ₹60 / pair']) expect(headlineIn(line, t)).toBe(line)
  })
})
