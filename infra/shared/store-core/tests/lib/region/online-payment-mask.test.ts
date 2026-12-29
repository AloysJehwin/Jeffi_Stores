import { describe, it, expect } from 'vitest'
import { maskIndiaOnlyFlags, ONLINE_PAYMENT_FLAGS } from '@/lib/region/country-policy'

const flags = { digitalProductsEnabled: true, codEnabled: true, razorpayEnabled: true, subscriptionsEnabled: true } as any

describe('an online payment abroad', () => {
  it('gives digital products back to a store abroad, and nothing else', () => {
    expect(ONLINE_PAYMENT_FLAGS).toEqual(['digitalProductsEnabled'])
    const m = maskIndiaOnlyFlags(flags, { country: 'DE' }, { onlinePayment: true })
    expect(m).toMatchObject({ digitalProductsEnabled: true, codEnabled: false, razorpayEnabled: false, subscriptionsEnabled: false })
    expect(maskIndiaOnlyFlags({ ...flags, digitalProductsEnabled: false }, { country: 'DE' }, { onlinePayment: true }).digitalProductsEnabled).toBe(false)
  })

  it('keeps them off without one, and leaves an Indian store untouched', () => {
    expect(maskIndiaOnlyFlags(flags, { country: 'DE' }).digitalProductsEnabled).toBe(false)
    expect(maskIndiaOnlyFlags(flags, { country: 'IN' }, { onlinePayment: true })).toBe(flags)
  })
})
