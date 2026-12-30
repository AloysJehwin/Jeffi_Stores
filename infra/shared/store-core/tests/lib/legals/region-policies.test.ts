import { describe, it, expect } from 'vitest'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'
import type { Policy } from '@/lib/legals/policies'
import { policies } from '@/lib/legals/policies'
import { buildTenantPolicies, TENANT_HIDDEN_POLICIES, withReturnCharge, type TenantLegalInfo } from '@/lib/legals/template'
import { legalTerms } from '@/lib/legals/international'

// A store's policies follow its country: India's text unchanged, a store abroad its own law, city, currency and rights.

const abroad = (country: string): StoreRegion => ({ country, isIndia: false, ...defaultsForCountry(country) })
const DE = abroad('DE')

const indianStore: TenantLegalInfo = {
  businessName: 'Asha Traders',
  slug: 'asha',
  address: '12 MG Road, Pune 411001',
  jurisdiction: 'Pune, Maharashtra',
  city: 'Pune',
  email: 'hello@asha.example',
}
const germanStore: TenantLegalInfo = {
  businessName: 'Brezel Haus',
  slug: 'brezel',
  legalName: 'Brezel Haus GmbH',
  address: 'Leopoldstraße 1, 80802 München',
  jurisdiction: 'München, Bayern',
  city: 'München',
  email: 'hallo@brezel.example',
}

const bySlug = (list: Policy[], slug: string) => list.find(p => p.slug === slug)!
const section = (p: Policy, heading: string) => p.sections.find(s => s.heading === heading)!
const text = (list: Policy[]) =>
  list.flatMap(p => [p.title, p.description, ...p.sections.flatMap(s => [s.heading, ...[s.body].flat()])]).join('\n')

const INDIAN_TERMS = [
  /\bGST/, /Razorpay/, /Delhivery/, /\bUPI\b/, /\bPIN code/i, /\bSMS\b/, /\bIST\b/, /Raipur/, /Chhattisgarh/, /Grievance/i,
  /pan-India/, /across India/, /\bHSN\b/, /\bMRP\b/, /DPDP/, /NCDRC/, /consumerhelpline/, /Information Technology Act/,
  /₹/, /Rupee/, /Indian/, /\+91/,
]

describe('tenant policies in India', () => {
  it('are the same with India’s region as without one', () => {
    const today = buildTenantPolicies(indianStore)
    expect(buildTenantPolicies(indianStore, INDIA_REGION)).toEqual(today)
    expect(buildTenantPolicies(indianStore, null)).toEqual(today)
  })

  it('keep Indian law, rupees and the grievance officer', () => {
    const list = buildTenantPolicies(indianStore, INDIA_REGION)
    const terms = bySlug(list, 'terms-and-conditions')
    expect([section(terms, '4. Catalog, prices, and stock').body].flat()[0]).toBe('All prices are in Indian Rupees and inclusive of GST unless stated otherwise.')
    expect(section(terms, '11. Governing law').body).toBe('Indian law. Disputes go to the courts in Pune, Maharashtra.')
    expect(bySlug(list, 'grievance-redressal').title).toBe('Grievance Redressal')
    expect(list.map(p => p.slug)).toContain('return-refund-policy')
    expect(text(list)).not.toMatch(/withdraw from (?:your|a|the) purchase/)
  })

  it('a region without isIndia reads as India', () => {
    const noFlag = { country: 'DE', ...defaultsForCountry('DE') } as unknown as StoreRegion
    expect(buildTenantPolicies(germanStore, noFlag)).toEqual(buildTenantPolicies(germanStore))
  })
})

describe('tenant policies of a German store', () => {
  const de = buildTenantPolicies(germanStore, DE)
  const india = buildTenantPolicies(germanStore, INDIA_REGION)

  it('keep every page address and order, with the legal notice after them', () => {
    expect(de.map(p => p.slug)).toEqual([...india.map(p => p.slug), 'legal-notice'])
    for (const hidden of TENANT_HIDDEN_POLICIES) expect(de.map(p => p.slug)).not.toContain(hidden)
  })

  it('name German law, the store’s city and EUR', () => {
    const terms = bySlug(de, 'terms-and-conditions')
    const law = String(section(terms, '11. Governing law').body)
    expect(law).toContain('The law of Germany applies.')
    expect(law).toContain('courts in München, Germany')
    expect([section(terms, '4. Catalog, prices, and stock').body].flat()[0]).toMatch(/^All prices are in EUR\b.*taxes are as stated/)
    expect(terms.sections.map(s => s.heading)).not.toContain('5b. Subscriptions & auto-debit')
  })

  it('do not cap the liability a shopper is owed, unlike India’s and the US’s terms', () => {
    const liability = (list: Policy[]) => [section(bySlug(list, 'terms-and-conditions'), '9. Liability').body].flat().join(' ')
    expect(liability(de)).toContain('liable without limit for death or injury')
    expect(liability(de)).not.toContain('capped at the order value')
    expect(String(section(bySlug(de, 'terms-and-conditions'), '10. Changes').body)).toContain('Each order follows the terms that were on our site when you placed it.')
    expect(liability(india)).toContain('capped at the order value')
    expect(liability(buildTenantPolicies(germanStore, abroad('US')))).toContain('capped at the order value')
  })

  it('open the returns policy with the 14-day right of withdrawal', () => {
    const returns = bySlug(de, 'return-refund-policy')
    expect(returns.sections[0].heading).toBe('Your Right of Withdrawal (14 Days)')
    const body = [returns.sections[0].body].flat()
    expect(body[0]).toBe('You have the right to withdraw from your purchase within 14 days without giving any reason.')
    // The model form is addressed to the store, not the platform.
    expect(body.at(-1)).toContain('To Brezel Haus GmbH, Leopoldstraße 1, 80802 München, hallo@brezel.example:')
  })

  it('carry no Indian law, tax, payment or carrier terms and no phone number', () => {
    const all = text(de)
    for (const term of INDIAN_TERMS) expect(all).not.toMatch(term)
  })

  it('turn the grievance page into a plain complaints page at the same address', () => {
    const page = bySlug(de, 'grievance-redressal')
    expect(page.title).toBe('Complaints')
    expect(text([page])).not.toMatch(/officer/i)
    expect(text([page])).toContain('hallo@brezel.example')
  })

  it('put the store’s operator and address in the privacy contact', () => {
    const contact = String(section(bySlug(de, 'privacy-policy'), '14. Contact').body)
    expect(contact).toContain('Postal: Brezel Haus GmbH, Leopoldstraße 1, 80802 München.')
    expect(contact).not.toContain('jeffistores')
  })
})

describe('tenant policies of a store outside Europe', () => {
  const us = buildTenantPolicies({ ...germanStore, city: 'Austin' }, abroad('US'))

  it('use the store’s country without a right of withdrawal', () => {
    const terms = bySlug(us, 'terms-and-conditions')
    expect(String(section(terms, '11. Governing law').body)).toContain('The law of the United States applies.')
    expect(bySlug(us, 'return-refund-policy').sections[0].heading).toBe('1. Returns — Defective Products Only')
    expect(String(section(bySlug(us, 'privacy-policy'), '8. Where it is stored').body)).toContain('outside the United States, including in India.')
    for (const term of INDIAN_TERMS) expect(text(us)).not.toMatch(term)
  })
})

describe('the words of a store’s ready-made pages', () => {
  // Words of the software, not of a shop. "Jeffi Commerce platform" explains the name on a bank statement.
  const JARGON = /\bSaaS\b|\bOTPs?\b|\bRFQs?\b|\bRVP\b|\bAPIs?\b|\bUI\b|\buptime\b|\bflows\b|\binfrastructure\b|(?<!Jeffi Commerce )\bplatform\b/i
  // Left out: the privacy policy, which promises to ask for consent again with every change of its text.
  const shopperPages = (list: Policy[]) => list.filter(p => p.slug !== 'privacy-policy')

  it.each([
    ['an Indian store', buildTenantPolicies(indianStore, INDIA_REGION)],
    ['a German store', buildTenantPolicies(germanStore, DE)],
    ['a store in the US', buildTenantPolicies(germanStore, abroad('US'))],
  ])('are a shop’s own: %s', (_store, list) => {
    const lines = text(shopperPages(list)).split('\n')
    expect(lines.length).toBeGreaterThan(100)
    expect(lines.filter(line => JARGON.test(line))).toEqual([])
  })
})

describe('legalTerms', () => {
  it('reads the country, city, currency and whether European consumer rules apply', () => {
    expect(legalTerms({ country: 'DE', currency: 'EUR' }, ' München ')).toMatchObject({ code: 'DE', country: 'Germany', place: 'München, Germany', europe: true })
    expect(legalTerms({ country: 'DE', currency: 'EUR' }).currency).toMatch(/^EUR/)
    expect(legalTerms({ country: 'GB', currency: 'GBP' }, 'London')).toMatchObject({ country: 'the United Kingdom', place: 'London, United Kingdom', europe: true })
    expect(legalTerms({ country: 'NO', currency: 'NOK' }).europe).toBe(true)
    expect(legalTerms({ country: 'US', currency: 'USD' })).toMatchObject({ place: 'the United States', europe: false })
    expect(legalTerms({ country: 'AE', currency: 'AED' }).europe).toBe(false)
  })
})

describe('the flagship list', () => {
  it('keeps India’s policies in order and appends the unlisted international agreement', () => {
    expect(policies.map(p => p.slug)).toEqual([
      'merchant-agreement', 'privacy-policy', 'terms-and-conditions', 'return-refund-policy', 'shipping-policy',
      'cancellation-policy', 'warranty-policy', 'faq', 'account-deletion', 'grievance-redressal', 'merchant-agreement-international',
    ])
    expect(policies.at(-1)!.unlisted).toBe(true)
  })
})

describe('a store’s return charge in its return policy', () => {
  const returns = (info: TenantLegalInfo, region?: StoreRegion) => bySlug(buildTenantPolicies(info, region), 'return-refund-policy')
  const refunds = (p: Policy) => [section(p, '6. Refunds').body].flat()

  it('is named in the refund step and the refunds section, and the pickup is no longer all the store’s cost', () => {
    const p = returns({ ...indianStore, returnCharge: '₹100' }, INDIA_REGION)
    expect(text([p])).toContain('Step 5: Refund, less the return charge of ₹100, issued within 7–10 business days of receiving the returned item.')
    expect(refunds(p).at(-1)).toBe('A return charge of ₹100 is kept back from the refund of each return.')
    expect(text([p])).toContain('every return pickup incurs a logistics cost, and we want to keep prices fair for all customers.')
    expect(text([p])).not.toMatch(/bear on your behalf/)
  })

  it('changes nothing without one, nor any other page with one', () => {
    const plain = buildTenantPolicies(indianStore, INDIA_REGION)
    expect(text([bySlug(plain, 'return-refund-policy')])).toMatch(/that we bear on your behalf/)
    const charged = buildTenantPolicies({ ...indianStore, returnCharge: '₹100' }, INDIA_REGION)
    expect(charged.filter(p => p.slug !== 'return-refund-policy')).toEqual(plain.filter(p => p.slug !== 'return-refund-policy'))
    expect(withReturnCharge(policies)).toBe(policies)
  })

  it('abroad, priced in the store’s currency', () => {
    const p = returns({ ...germanStore, returnCharge: '€5' }, DE)
    expect(text([p])).toContain('Step 5: Refund, less the return charge of €5, issued')
    expect(refunds(p).at(-1)).toBe('A return charge of €5 is kept back from the refund of each return.')
  })
})
