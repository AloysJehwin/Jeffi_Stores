import { describe, it, expect } from 'vitest'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'
import type { Policy } from '@/lib/legals/policies'
import { buildTenantPolicies, type TenantLegalInfo } from '@/lib/legals/template'
import { WITHDRAWAL, legalTerms } from '@/lib/legals/international'
import { isEuMember } from '@/lib/legals/europe'
import { legalPhone } from '@/lib/legals/eu-phone'

// A store in an EU member state names its phone number on its legal pages, and only there; no other store ever does.

const PHONE = '+49 891234567'
const abroad = (country: string): StoreRegion => ({ country, isIndia: false, ...defaultsForCountry(country) })
const store: TenantLegalInfo = {
  businessName: 'Brezel Haus',
  slug: 'brezel',
  legalName: 'Brezel Haus GmbH',
  address: 'Leopoldstraße 1, 80802 München',
  jurisdiction: 'München, Bayern',
  city: 'München',
  email: 'hallo@brezel.example',
  phone: PHONE,
}
const noPhone: TenantLegalInfo = { ...store, phone: undefined }

const bySlug = (list: Policy[], slug: string) => list.find(p => p.slug === slug)!
const section = (p: Policy, heading: string) => p.sections.find(s => s.heading === heading)!
const lines = (p: Policy, heading: string) => [section(p, heading).body].flat()
const text = (list: Policy[]) =>
  list.flatMap(p => [p.title, p.description, ...p.sections.flatMap(s => [s.heading, ...[s.body].flat()])]).join('\n')

describe('isEuMember', () => {
  it('is true for the EU’s member states only', () => {
    for (const code of ['DE', 'FR', 'AT', 'IE', 'NL', 'IT', 'PL', ' de ']) expect(isEuMember(code)).toBe(true)
    for (const code of ['GB', 'NO', 'IS', 'LI', 'CH', 'US', 'IN', 'AE', '', null, undefined]) expect(isEuMember(code)).toBe(false)
  })
})

describe('legalPhone', () => {
  it('prints a store in the EU’s number in international form', () => {
    expect(legalPhone('089 1234567', 'DE')).toBe(PHONE)
    expect(legalPhone('+49 (0)89 123 45 67', 'DE')).toBe(PHONE)
    expect(legalPhone('0049 89 1234567', 'AT')).toBe(PHONE)
    expect(legalPhone('06 1234 5678', 'IT')).toBe('+39 0612345678')
    expect(legalPhone('+44 20 7946 0958', 'FR')).toBe('+44 2079460958')
  })

  it('prints nothing for a store outside the EU', () => {
    for (const code of ['GB', 'NO', 'IS', 'LI', 'CH', 'US', 'IN', '', null]) expect(legalPhone('+44 20 7946 0958', code)).toBeUndefined()
  })

  it('prints nothing when no number is saved, or something that is not one', () => {
    for (const raw of ['', '   ', null, undefined, 'ask us']) expect(legalPhone(raw, 'DE')).toBeUndefined()
  })
})

describe('legalTerms', () => {
  it('keeps the phone for a store in the EU only', () => {
    expect(legalTerms({ country: 'DE', currency: 'EUR' }, 'München', ` ${PHONE} `).phone).toBe(PHONE)
    expect(legalTerms({ country: 'DE', currency: 'EUR' }, 'München', '  ')).not.toHaveProperty('phone')
    for (const country of ['GB', 'NO', 'CH', 'US', 'IN']) {
      expect(legalTerms({ country, currency: 'EUR' }, undefined, PHONE)).not.toHaveProperty('phone')
    }
  })
})

describe('a German store with a phone number', () => {
  const de = buildTenantPolicies(store, abroad('DE'))

  it('prints it on the legal notice', () => {
    expect(lines(bySlug(de, 'legal-notice'), 'Contact')).toEqual([
      'Email: hallo@brezel.example',
      `Phone: ${PHONE}`,
      'Support page: brezel.jeffistores.in/support',
    ])
  })

  it('names it with the address and email in the withdrawal text and the model form', () => {
    const withdrawal = lines(bySlug(de, 'return-refund-policy'), WITHDRAWAL.heading)
    expect(withdrawal).toContain(
      `To withdraw, tell us (Brezel Haus GmbH, Leopoldstraße 1, 80802 München, phone ${PHONE}, email hallo@brezel.example) of your decision with a clear statement before the 14 days are over, for example by letter or email, or with the return option in My Orders. You may use the model form at the end of this section, but you do not have to.`
    )
    expect(withdrawal.at(-1)).toContain(
      `Model withdrawal form — To Brezel Haus GmbH, Leopoldstraße 1, 80802 München, phone ${PHONE}, email hallo@brezel.example: I hereby give notice`
    )
  })

  it('prints it in the contact sections of the privacy policy, the terms and the complaints page', () => {
    expect(section(bySlug(de, 'privacy-policy'), '14. Contact').body).toBe(
      `Privacy questions: hallo@brezel.example. Phone: ${PHONE}. Complaints: see the Complaints page. Postal: Brezel Haus GmbH, Leopoldstraße 1, 80802 München.`
    )
    expect(section(bySlug(de, 'terms-and-conditions'), '12. Contact').body).toBe(
      `For account, order, or terms-related queries write to hallo@brezel.example or call ${PHONE}. How to make a complaint is set out on the Complaints page.`
    )
    expect(lines(bySlug(de, 'grievance-redressal'), '2. How to Make a Complaint')[0]).toBe(
      `Step 1: Contact us through the Support page, by email at hallo@brezel.example or by phone on ${PHONE}, with full details of your complaint.`
    )
  })

  it('prints it nowhere else', () => {
    // Legal notice, withdrawal text and form, privacy 14, terms 12, complaints.
    expect(text(de).split(PHONE).length - 1).toBe(6)
    const named = new Set(['legal-notice', 'return-refund-policy', 'privacy-policy', 'terms-and-conditions', 'grievance-redressal'])
    expect(text(de.filter(p => !named.has(p.slug)))).not.toContain(PHONE)
  })
})

describe('a German store without a phone number', () => {
  const de = buildTenantPolicies(noPhone, abroad('DE'))

  it('leaves the line out everywhere', () => {
    expect(text(de)).not.toMatch(/\+49|Phone: \+|or call \+|by phone on|, phone \+/)
    expect(lines(bySlug(de, 'legal-notice'), 'Contact')).toEqual(['Email: hallo@brezel.example', 'Support page: brezel.jeffistores.in/support'])
    expect(section(bySlug(de, 'terms-and-conditions'), '12. Contact').body).toBe(
      'For account, order, or terms-related queries write to hallo@brezel.example. How to make a complaint is set out on the Complaints page.'
    )
    expect(lines(bySlug(de, 'grievance-redressal'), '2. How to Make a Complaint')[0]).toBe(
      'Step 1: Contact us through the Support page, or by email at hallo@brezel.example, with full details of your complaint.'
    )
  })
})

describe('a store outside the EU', () => {
  it.each([
    ['British', abroad('GB')],
    ['Norwegian', abroad('NO')],
    ['American', abroad('US')],
    ['Indian', INDIA_REGION],
  ])('never prints a phone number, even when one is passed in (%s)', (_, region) => {
    const list = buildTenantPolicies(store, region)
    expect(text(list)).not.toContain(PHONE)
    expect(list).toEqual(buildTenantPolicies(noPhone, region))
  })
})
