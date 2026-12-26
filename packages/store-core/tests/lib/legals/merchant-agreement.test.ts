import { describe, it, expect } from 'vitest'
import type { Policy } from '@/lib/legals/policies'
import { getMerchantAgreement, getPolicyBySlug } from '@/lib/legals/policies'
import { MERCHANT_AGREEMENT, MERCHANT_AGREEMENT_INTL, merchantAgreementSlug } from '@/lib/legals/merchant-agreement'
import { TENANT_HIDDEN_POLICIES } from '@/lib/legals/template'

// The seller agreement a store accepts: today's text in India, a version without India's tax and payment clauses abroad.

const lines = (p: Policy) => p.sections.flatMap(s => [s.heading, ...[s.body].flat()]).join('\n')
// The licences panel links here; the page builds the anchor from the heading.
const anchor = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

describe('merchantAgreementSlug', () => {
  it('is India’s for India, no country or one it does not know, the international one elsewhere', () => {
    for (const c of ['IN', 'in', '', null, undefined, 'XX']) expect(merchantAgreementSlug(c)).toBe(MERCHANT_AGREEMENT)
    for (const c of ['DE', 'GB', 'us', 'AE']) expect(merchantAgreementSlug(c)).toBe(MERCHANT_AGREEMENT_INTL)
  })
})

describe('getMerchantAgreement', () => {
  const india = getMerchantAgreement('IN')
  const germany = getMerchantAgreement('DE')

  it('returns today’s agreement for India and by default', () => {
    expect(india).toBe(getPolicyBySlug(MERCHANT_AGREEMENT))
    expect(getMerchantAgreement()).toBe(india)
    expect(lines(india)).toContain('PAN, a valid 15-digit GSTIN, and a business address with a serviceable 6-digit pincode')
    expect(lines(india)).toContain('You must provide a valid GST certificate')
  })

  it('returns an unlisted agreement for Germany without PAN, GSTIN, pincode or GST certificate clauses', () => {
    expect(germany.slug).toBe(MERCHANT_AGREEMENT_INTL)
    expect(germany.unlisted).toBe(true)
    const text = lines(germany)
    for (const term of [/\bPAN\b/, /GSTIN/, /\bGST\b/, /15-digit/, /6-digit/, /pincode/i, /Razorpay/, /Delhivery/, /FSSAI/, /Drugs and Cosmetics/, /illegal to sell in India/]) {
      expect(text).not.toMatch(term)
    }
  })

  it('keeps the section numbers and the restricted-categories anchor', () => {
    expect(germany.sections.map(s => s.heading)).toEqual(india.sections.map(s => s.heading))
    expect(germany.sections.map(s => anchor(s.heading))).toContain('6-restricted-categories-licences-certificates-required')
  })

  it('keeps Jeffi’s own governing law and contact', () => {
    const last = (p: Policy) => p.sections.slice(-2)
    expect(last(germany)).toEqual(last(india))
  })

  it('is hidden from every tenant store, like India’s', () => {
    expect(TENANT_HIDDEN_POLICIES.has(MERCHANT_AGREEMENT)).toBe(true)
    expect(TENANT_HIDDEN_POLICIES.has(MERCHANT_AGREEMENT_INTL)).toBe(true)
  })
})
