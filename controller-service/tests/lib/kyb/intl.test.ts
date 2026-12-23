import { describe, it, expect, vi } from 'vitest'

// owners.ts reaches the control-plane pool only inside its queries; nothing here runs one.
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: vi.fn() }))

import {
  addressIssue,
  addressProblem,
  intlComplianceProblem,
  isE164,
  normalizeTaxId,
  oneLineAddress,
  postcodeIssue,
  regionIssue,
  taxIdIssue,
  taxIdProblem,
  taxIdRequired,
} from '@controller/lib/kyb/intl'
import { evaluateKyb, type KybDoc, type KybProfile } from '@controller/lib/kyb/requirements'
import { RESTRICTED_MESSAGE, RESTRICTED_QUESTION } from '@controller/lib/catalog/compliance'
import { ownerPhoneE164 } from '@/lib/tenant-registry/owners'

const BERLIN = { line1: 'Invalidenstraße 1', line2: '', city: 'Berlin', region: '', postcode: '10115' }

describe('tax IDs outside India (D10)', () => {
  it('asks the EU and the UK for a VAT number, and nobody else', () => {
    expect(taxIdRequired('DE')).toBe(true)
    expect(taxIdRequired('FR')).toBe(true)
    expect(taxIdRequired('GB')).toBe(true)
    expect(taxIdRequired('US')).toBe(false)
    expect(taxIdRequired('AE')).toBe(false)
  })

  it('keeps letters and digits in capitals and adds a missing VAT prefix', () => {
    expect(normalizeTaxId('DE', 'de 123 456 789')).toBe('DE123456789')
    expect(normalizeTaxId('DE', '123456789')).toBe('DE123456789')
    expect(normalizeTaxId('GR', '123456789')).toBe('EL123456789')
    expect(normalizeTaxId('US', '12-3456789')).toBe('123456789')
    expect(normalizeTaxId('US', '')).toBe('')
  })

  it('says what is wrong with one', () => {
    expect(taxIdIssue('DE', '')).toBe('vatMissing')
    expect(taxIdIssue('DE', 'FR123456789')).toBe('vatPrefix')
    expect(taxIdIssue('DE', 'DE1')).toBe('vatCheck')
    expect(taxIdIssue('DE', 'DE123456789')).toBeNull()
    expect(taxIdIssue('GB', 'XI123456789')).toBeNull()
    expect(taxIdIssue('US', '')).toBeNull()
    expect(taxIdIssue('US', 'AB')).toBe('taxCheck')
    expect(taxIdProblem('DE', 'FR123456789')).toBe('A VAT number from this country starts with DE.')
    expect(taxIdProblem('GR', 'DE123456789')).toBe('A VAT number from this country starts with EL.')
  })
})

describe('addresses outside India', () => {
  it("checks the postcode against the country's format", () => {
    expect(postcodeIssue('DE', '')).toBe('postcodeMissing')
    expect(postcodeIssue('DE', '1011')).toBe('postcodeCheck')
    expect(postcodeIssue('DE', '10115')).toBeNull()
    expect(addressProblem('DE', 'postcodeCheck')).toBe('Check the postcode, like 10115.')
  })

  it('takes a listed region by code or name, and needs one where the country does', () => {
    expect(regionIssue('US', '')).toBe('regionMissing')
    expect(regionIssue('US', 'XX')).toBe('regionCheck')
    expect(regionIssue('US', 'TX')).toBeNull()
    expect(regionIssue('US', 'texas')).toBeNull()
    expect(regionIssue('DE', '')).toBeNull()
  })

  it('gives the first gap in form order, and writes the address on one line with the country', () => {
    expect(addressIssue('DE', BERLIN)).toBeNull()
    expect(addressIssue('DE', { ...BERLIN, line1: '1' })).toBe('line1')
    expect(addressIssue('DE', { ...BERLIN, postcode: '' })).toBe('postcodeMissing')
    expect(oneLineAddress('DE', BERLIN)).toBe('Invalidenstraße 1, Berlin, 10115, Germany')
    expect(oneLineAddress('US', { line1: '1 Main St', line2: 'Suite 2', city: 'Austin', region: 'TX', postcode: '73301' })).toContain('1 Main St, Suite 2, Austin, Texas 73301')
  })
})

describe('phones and licences outside India', () => {
  it('reads E.164 only', () => {
    expect(isE164('+4915112345678')).toBe(true)
    expect(isE164('4915112345678')).toBe(false)
    expect(isE164('+0123456789')).toBe(false)
    expect(isE164('+49 151')).toBe(false)
  })

  it("keeps India's mobile rule for India's code and takes any other country's number as E.164", () => {
    expect(ownerPhoneE164('+49 151 1234 5678')).toBe('+4915112345678')
    expect(ownerPhoneE164('+44 20 7946 0000')).toBe('+442079460000')
    expect(ownerPhoneE164('9876543210')).toBe('+919876543210')
    expect(ownerPhoneE164('+91 98765 43210')).toBe('+919876543210')
    expect(ownerPhoneE164('+91 12345 67890')).toBeNull()
    expect(ownerPhoneE164('+1 23')).toBeNull()
    expect(ownerPhoneE164('')).toBeNull()
  })

  it('asks only the restricted-goods question', () => {
    expect(intlComplianceProblem({ [RESTRICTED_QUESTION]: false })).toBeNull()
    expect(intlComplianceProblem({ [RESTRICTED_QUESTION]: true })).toBe(RESTRICTED_MESSAGE)
    expect(intlComplianceProblem({})).toMatch(/^Answer/)
  })
})

const profile = (over: Partial<KybProfile> = {}): KybProfile => ({
  status: 'pending',
  business_name: 'Fischer Handel GmbH',
  trade_name: null,
  entity_type: null,
  business_type: null,
  pan: 'DE123456789',
  gst_number: null,
  gst_registered: null,
  gst_exempt_reason: null,
  address_line: 'Invalidenstraße 1',
  address_city: 'Berlin',
  address_state: '',
  address_pincode: '10115',
  authorized_name: 'Lena Fischer',
  website: null,
  messaging_use: null,
  ...over,
})
const doc = (docType: string, over: Partial<KybDoc> = {}): KybDoc => ({
  id: docType,
  doc_type: docType,
  doc_number: null,
  expires_on: null,
  status: 'pending',
  review_note: null,
  analysis: null,
  analysis_status: 'done',
  owner_note: null,
  ...over,
})
const DOCS = [doc('photo_id'), doc('address_proof')]

describe('evaluateKyb outside India (D18)', () => {
  it('needs the ID, the proof of address and the VAT number, not PAN, GST or a payout account', () => {
    const { items, services } = evaluateKyb({ profile: profile(), docs: DOCS, bankVerified: false, licences: null, country: 'DE' })
    expect(items.pan.state).toBe('not_needed')
    expect(items.gst.state).toBe('not_needed')
    expect(items.bank.state).toBe('not_needed')
    expect(items.registration.state).toBe('not_needed')
    expect(items.photo_id?.state).toBe('review')
    expect(items.address_proof?.state).toBe('review')
    expect(items.tax_id?.state).toBe('complete')
    expect(services.store.required).toEqual(expect.arrayContaining(['photo_id', 'address_proof', 'tax_id']))
    expect(services.store.required).not.toContain('pan')
    expect(services.store.ready).toBe(true)
  })

  it("holds a German store without its VAT number, but not an American one without a tax ID", () => {
    const de = evaluateKyb({ profile: profile({ pan: null }), docs: DOCS, bankVerified: false, licences: null, country: 'DE' })
    expect(de.items.tax_id).toMatchObject({ state: 'missing', problem: 'Enter the business’s VAT number.' })
    expect(de.services.store.todo).toContain('tax_id')
    const us = evaluateKyb({
      profile: profile({ pan: null, address_line: '1 Main St', address_city: 'Austin', address_state: 'TX', address_pincode: '73301' }),
      docs: DOCS,
      bankVerified: false,
      licences: null,
      country: 'US',
    })
    expect(us.items.tax_id?.state).toBe('not_needed')
    expect(us.services.store.ready).toBe(true)
  })

  it('lists a missing document, and checks the registration number when the business sent one', () => {
    const { items, services } = evaluateKyb({
      profile: profile(),
      docs: [doc('photo_id'), doc('business_reg')],
      bankVerified: false,
      licences: null,
      country: 'DE',
    })
    expect(items.address_proof).toMatchObject({ state: 'missing', problem: 'Upload your proof of address.' })
    expect(items.registration).toMatchObject({ state: 'invalid', problem: 'Enter the Registration number.' })
    expect(services.store.ready).toBe(false)
  })

  it('stays the Indian evaluation for India and for a store with no country', () => {
    const india = evaluateKyb({ profile: null, docs: [], bankVerified: false, licences: null, country: 'IN' })
    expect(india.services.store.required).toContain('pan')
    expect(india.items.photo_id).toBeUndefined()
    expect(evaluateKyb({ profile: null, docs: [], bankVerified: false, licences: null })).toEqual(india)
  })
})
