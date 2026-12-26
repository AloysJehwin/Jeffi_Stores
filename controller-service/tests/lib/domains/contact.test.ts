import { describe, it, expect } from 'vitest'
import { ContactSchema, defaultContact, firstIssue, registryPhone } from '@controller/lib/domains/contact'
import { contactText, type DomainContact } from '@controller/app/(ecom)/ecom/_domains/types'

const PERSON = { contactType: 'PERSON' as const, firstName: 'Anna', lastName: 'Schmidt', email: 'anna@shop.test', addressLine1: 'Hauptstrasse 1', city: 'Berlin' }
const DE: DomainContact = { ...PERSON, phoneNumber: '+4915112345678', state: '', zipCode: '10115', countryCode: 'DE' }
const IN: DomainContact = { ...PERSON, phoneNumber: '9876543210', addressLine1: '1 MG Road', city: 'Pune', state: 'MH', zipCode: '411001', countryCode: 'IN' }
const refused = (c: unknown) => {
  const r = ContactSchema.safeParse(c)
  return r.success ? null : firstIssue(r.error)
}
const key = (k: string) => k

describe('a domain contact outside India', () => {
  it('takes a German contact with no state, the phone as +CC.NUMBER', () => {
    expect(ContactSchema.parse(DE)).toMatchObject({ phoneNumber: '+49.15112345678', state: '', zipCode: '10115', countryCode: 'DE' })
    expect(registryPhone('+49 89 1234567')).toBe('+49.891234567')
    expect(registryPhone('015112345678')).toBeNull()
  })

  it("refuses what the registrar would, by the address's country", () => {
    expect(refused({ ...DE, zipCode: '1011' })).toBe('zipCode: Check the postcode, like 10115.')
    expect(refused({ ...DE, phoneNumber: '015112345678' })).toBe('phoneNumber: Enter the phone number with its country code')
    expect(refused({ ...DE, countryCode: 'US', zipCode: '94105' })).toBe('state: Choose the state.')
    expect(ContactSchema.parse({ ...DE, countryCode: 'US', state: 'CA', zipCode: '94105' })).toMatchObject({ state: 'California' })
  })

  it('names the first problem before the application goes out', () => {
    expect(contactText(DE, key, 'DE')).toBeNull()
    expect(contactText({ ...DE, zipCode: '1011' }, key, 'DE')).toBe('onboard.intl.checks.postcodeCheck')
    expect(contactText({ ...DE, phoneNumber: '015112345678' }, key, 'DE')).toBe('domains.contactProblem.phoneCode')
    expect(contactText({ ...DE, city: '' }, key, 'DE')).toBe('domains.contactProblem.addressCity')
  })

  it('prefills from the address in parts and leaves the mobile for the server to convert', () => {
    const address = { line: 'Hauptstrasse 1', city: 'Berlin', region: '', postcode: '10115' }
    expect(defaultContact({ ownerName: 'Anna Schmidt', email: 'anna@shop.test', mobile: '+4915112345678', country: 'DE', address })).toMatchObject({
      phoneNumber: '+4915112345678',
      addressLine1: 'Hauptstrasse 1',
      city: 'Berlin',
      state: '',
      zipCode: '10115',
      countryCode: 'DE',
    })
  })
})

describe('a domain contact in India, as before', () => {
  it('turns a ten-digit mobile into +91 and needs a state', () => {
    expect(ContactSchema.parse({ ...IN, countryCode: undefined })).toMatchObject({ phoneNumber: '+91.9876543210', countryCode: 'IN' })
    expect(refused({ ...IN, phoneNumber: '123456' })).toBe('phoneNumber: Enter the phone as +91.9876543210')
    expect(refused({ ...IN, state: '' })).toMatch(/^state: /)
    expect(contactText({ ...IN, zipCode: '4' }, key, 'IN')).toBe('domains.contactProblem.pin')
    expect(contactText({ ...IN, phoneNumber: '98765' }, key)).toBe('domains.contactProblem.phone')
  })

  it('prefills from the pickup warehouse as before', () => {
    expect(defaultContact({ ownerName: 'Ravi Kumar', email: 'r@shop.test', mobile: '9876543210', warehouse: { sellerAddress: '1 MG Road', originPincode: '411001' } })).toEqual({
      contactType: 'PERSON',
      firstName: 'Ravi',
      lastName: 'Kumar',
      organizationName: '',
      email: 'r@shop.test',
      phoneNumber: '+91.9876543210',
      addressLine1: '1 MG Road',
      city: '',
      state: '',
      zipCode: '411001',
      countryCode: 'IN',
    })
  })
})
