import { describe, it, expect } from 'vitest'
import { CAMPAIGN_SAMPLE_VARS, campaignSampleVars, previewSubject } from '@/lib/templates/email-preview'

describe('campaignSampleVars', () => {
  it("keeps India's samples", () => {
    expect(campaignSampleVars()).toBe(CAMPAIGN_SAMPLE_VARS)
    expect(campaignSampleVars({ country: 'IN', currency: 'INR' })).toBe(CAMPAIGN_SAMPLE_VARS)
  })

  it("draws a store abroad's sample prices in its currency", () => {
    const v = campaignSampleVars({ country: 'DE', currency: 'EUR' })
    expect(String(v.itemsHtml)).toContain('€1,200.00')
    expect(String(v.cartItems)).toBe(String(v.itemsHtml))
    expect(String(v.productCard)).toContain('€799.00')
    expect(`${v.itemsHtml}${v.productCard}`).not.toContain('₹')
  })

  it("reads the points' worth in the store's own money abroad", () => {
    const template = 'A coupon worth up to ₹{pointsWorth} off'
    expect(previewSubject(template)).toBe('A coupon worth up to ₹ off')
    expect(previewSubject(template, undefined, { country: 'IN', currency: 'INR' })).toBe('A coupon worth up to ₹ off')
    expect(previewSubject(template, undefined, { country: 'DE', currency: 'EUR' })).toBe('A coupon worth up to €120.00 off')
  })
})
