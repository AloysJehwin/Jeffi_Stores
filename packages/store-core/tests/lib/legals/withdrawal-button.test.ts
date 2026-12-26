import { describe, it, expect } from 'vitest'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'
import type { Policy } from '@/lib/legals/policies'
import { buildTenantPolicies, type TenantLegalInfo } from '@/lib/legals/template'
import { WITHDRAWAL, legalNotice } from '@/lib/legals/international'

// A store in Europe's policies name the withdrawal button and carry a legal notice; India's and the US's change in nothing.

const abroad = (country: string): StoreRegion => ({ country, isIndia: false, ...defaultsForCountry(country) })
const BUTTON = 'Withdraw from contract here'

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
const lines = (p: Policy, heading: string) => [section(p, heading).body].flat()
const text = (list: Policy[]) =>
  list.flatMap(p => [p.title, p.description, ...p.sections.flatMap(s => [s.heading, ...[s.body].flat()])]).join('\n')

describe('a German store’s policies', () => {
  const de = buildTenantPolicies(germanStore, abroad('DE'))

  it('name the withdrawal button, where it is, its address and the email confirmation', () => {
    const withdrawal = lines(bySlug(de, 'return-refund-policy'), WITHDRAWAL.heading)
    const online = withdrawal.find(l => l.includes(BUTTON))!
    expect(online).toContain('at the foot of every page of our shop')
    expect(online).toContain('at brezel.jeffistores.in/withdrawal')
    expect(online).toContain('we confirm receipt of your withdrawal by email without delay')
    // The model form stays last.
    expect(withdrawal.at(-1)).toMatch(/^Model withdrawal form/)
  })

  it('agree in the return steps, cancellation, terms and FAQ', () => {
    const returns = bySlug(de, 'return-refund-policy')
    expect(lines(returns, '5. Return Process')[0]).toContain(BUTTON)
    expect(lines(returns, '5. Return Process')).toContain('Step 1: Contact us by email, or from My Orders, with your order number and defect details.')
    expect(String(section(bySlug(de, 'cancellation-policy'), '2. Cancellation After Dispatch').body)).toContain(BUTTON)
    expect(String(section(bySlug(de, 'terms-and-conditions'), '6. Cancellation, returns, refunds').body)).toContain(BUTTON)
    expect(lines(bySlug(de, 'faq'), 'Returns & Refunds')[0]).toContain(BUTTON)
  })

  it('drop the monthly return limit', () => {
    const returns = bySlug(de, 'return-refund-policy')
    expect(returns.sections.map(s => s.heading)).toContain('2. No Monthly Limit')
    expect(text([returns])).not.toMatch(/1 return or replacement request per calendar month/)
  })

  it('name the platform in the privacy policy, untouched by the store’s replacements', () => {
    const shared = lines(bySlug(de, 'privacy-policy'), '7. Who we share it with')
    expect(shared[0]).toBe(
      'Jeffi Commerce, which runs our online shop software: it hosts the store and its data, sends our emails and helps us with technical problems, only on our instructions.'
    )
  })

  it('end with a legal notice naming the operator, address and email', () => {
    const notice = de.at(-1)!
    expect(notice.slug).toBe('legal-notice')
    expect(notice.unlisted).toBeUndefined()
    expect(section(notice, 'Operator').body).toBe('Brezel Haus GmbH, Leopoldstraße 1, 80802 München')
    expect(lines(notice, 'Contact')).toEqual(['Email: hallo@brezel.example', 'Support page: brezel.jeffistores.in/support'])
    expect(text([notice])).not.toMatch(/Jeffi Stores|Raipur|jeffistores@|support@jeffistores/)
  })

  it('print the register and VAT numbers only when the store has them', () => {
    expect(de.at(-1)!.sections.map(s => s.heading)).toEqual(['Operator', 'Contact'])
    const notice = buildTenantPolicies({ ...germanStore, registrationNumber: ' HRB 123456 ', vatId: 'DE123456789' }, abroad('DE')).at(-1)!
    expect(section(notice, 'Register').body).toBe('Registration number: HRB 123456')
    expect(section(notice, 'VAT').body).toBe('VAT identification number: DE123456789')
    expect(legalNotice({ registration: '  ' }).sections.map(s => s.heading)).toEqual(['Operator', 'Contact'])
  })

  it('name who acts for the company and the register it stands in', () => {
    const notice = buildTenantPolicies({ ...germanStore, representative: ' Lena Beispiel, Tom Muster ', register: 'Amtsgericht München', registrationNumber: 'HRB 123456' }, abroad('DE')).at(-1)!
    expect(notice.sections.map(s => s.heading)).toEqual(['Operator', 'Represented by', 'Contact', 'Register'])
    expect(section(notice, 'Represented by').body).toBe('Lena Beispiel, Tom Muster')
    expect(section(notice, 'Register').body).toEqual(['Register: Amtsgericht München', 'Registration number: HRB 123456'])
    expect(section(legalNotice({ register: 'Companies House' }), 'Register').body).toBe('Register: Companies House')
  })
})

describe('stores outside Europe', () => {
  it('a US store has no button, no legal notice and no platform line', () => {
    const us = buildTenantPolicies({ ...germanStore, city: 'Austin' }, abroad('US'))
    expect(us.map(p => p.slug)).not.toContain('legal-notice')
    expect(text(us)).not.toContain(BUTTON)
    expect(text([bySlug(us, 'privacy-policy')])).not.toContain('Jeffi Commerce')
    const limit = lines(bySlug(us, 'return-refund-policy'), '2. Monthly Return & Replacement Limit')
    expect(limit[0]).toBe('Each customer is allowed a maximum of 1 return or replacement request per calendar month.')
    expect(limit).toHaveLength(5)
  })

  it('an Indian store has neither', () => {
    const india = buildTenantPolicies(germanStore, INDIA_REGION)
    expect(india.map(p => p.slug)).not.toContain('legal-notice')
    expect(text(india)).not.toContain(BUTTON)
    expect(text([bySlug(india, 'privacy-policy')])).not.toContain('Jeffi Commerce')
  })
})
