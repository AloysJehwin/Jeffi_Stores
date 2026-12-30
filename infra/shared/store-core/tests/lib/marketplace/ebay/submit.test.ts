import { describe, it, expect } from 'vitest'
import { pickPolicies } from '@/lib/marketplace/ebay/submit'
import { siteById } from '@/lib/marketplace/ebay/config'

describe("eBay's business policies per site", () => {
  const us = siteById('EBAY_US')!
  it('takes the default, else the only one', () => {
    expect(pickPolicies({ payment: [{ id: 'p' }], return: [{ id: 'r1', name: '' }, { id: 'r2', name: '', isDefault: true }], fulfillment: [{ id: 'f', name: '' }] } as any, us)).toEqual({
      policies: { payment: 'p', return: 'r2', fulfillment: 'f' },
      problems: [],
    })
  })

  it('says in words when there are several and no default, or none', () => {
    const r = pickPolicies({ payment: [], return: [{ id: 'r1', name: '' }, { id: 'r2', name: '' }], fulfillment: [{ id: 'f', name: '' }] }, us)
    expect(r.policies).toBeNull()
    expect(r.problems).toEqual([
      'Make a payment policy for eBay United States at eBay (Account › Business policies).',
      'eBay United States has 2 return policies and none is the default: mark one as the default at eBay.',
    ])
  })
})
