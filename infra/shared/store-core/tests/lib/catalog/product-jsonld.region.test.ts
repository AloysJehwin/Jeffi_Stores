import { describe, it, expect } from 'vitest'
import { returnPolicyLd } from '@/lib/catalog/product-jsonld'

// The return policy applies in the store's own country: India stays IN, a German store says DE.
describe('returnPolicyLd by store country', () => {
  const windowed = { return_window_days: 14 }
  const forbidden = { categories: { return_allowed: false } }

  it('an Indian store keeps IN, with or without the country passed', () => {
    expect(returnPolicyLd(windowed)?.applicableCountry).toBe('IN')
    expect(returnPolicyLd(windowed, 'IN')).toEqual(returnPolicyLd(windowed))
    expect(returnPolicyLd(forbidden, 'IN')).toEqual(returnPolicyLd(forbidden))
  })

  it('a German store names DE on both kinds of policy', () => {
    expect(returnPolicyLd(windowed, 'DE')).toEqual({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'DE',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 14,
    })
    expect(returnPolicyLd(forbidden, 'DE')?.applicableCountry).toBe('DE')
    expect(returnPolicyLd({}, 'DE')).toBeUndefined()
  })

  it('follows the product page where shoppers have a minimum of days', () => {
    const days = (p: object) => returnPolicyLd(p, 'DE', 14)?.merchantReturnDays
    expect([days({}), days({ return_window_days: 7 }), days({ return_window_days: 30 })]).toEqual([14, 14, 30])
    expect(returnPolicyLd({ return_window_days: 0 }, 'DE', 14)?.returnPolicyCategory).toMatch(/NotPermitted/)
    expect(returnPolicyLd(forbidden, 'DE', 14)).toEqual(returnPolicyLd(forbidden, 'DE'))
  })
})
