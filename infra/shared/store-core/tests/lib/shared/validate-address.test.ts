import { describe, it, expect } from 'vitest'
import { zAddress, zIndianPin, zPostal } from '@/lib/shared/validate'

type Result = { success: boolean; data?: Record<string, unknown>; error?: { issues: { path: PropertyKey[]; message: string }[] } }

function check(country: string, body: Record<string, unknown>): Result {
  return zAddress(country).safeParse(body) as unknown as Result
}

function messageFor(result: Result, field: string): string | undefined {
  return result.error?.issues.find(issue => issue.path.join('.') === field)?.message
}

describe('zPostal', () => {
  it('is zIndianPin for India', () => {
    expect(zPostal('IN')).toBe(zIndianPin)
    expect(zPostal('India')).toBe(zIndianPin)
  })

  it('checks other countries by their own pattern, upper-cased', () => {
    expect(zPostal('DE').safeParse('10115').success).toBe(true)
    expect(zPostal('DE').safeParse('1011').success).toBe(false)
    expect(zPostal('US').safeParse('94103-1234').success).toBe(true)
    expect(zPostal('GB').safeParse(' sw1a 1aa ').data).toBe('SW1A 1AA')
    expect(zPostal('GB').safeParse('12345').success).toBe(false)
  })

  it('reports a bad code as invalidFormat', () => {
    const result = zPostal('DE').safeParse('ABC')
    expect(result.success).toBe(false)
    expect(result.error?.issues[0].message).toBe('invalidFormat')
  })

  it('takes any short value where the country has no postcodes', () => {
    expect(zPostal('AE').safeParse('').success).toBe(true)
  })
})

describe('zAddress', () => {
  it('keeps India on the 6-digit PIN and a required state', () => {
    expect(check('IN', { address_line1: '12 MG Road', city: 'Chennai', state: 'Tamil Nadu', postal_code: '600017' }).success).toBe(true)
    expect(messageFor(check('IN', { address_line1: '12 MG Road', city: 'Chennai', state: 'Tamil Nadu', postal_code: '60001' }), 'postal_code')).toBe('Must be exactly 6 digits')
    expect(messageFor(check('IN', { address_line1: '12 MG Road', city: 'Chennai', state: ' ', postal_code: '600017' }), 'state')).toBe('Must not be empty')
  })

  it('Germany: needs a five-digit postcode and drops the region', () => {
    const ok = check('DE', { address_line1: 'Hauptstraße 5', city: 'Berlin', state: 'Berlin', postal_code: '10115' })
    expect(ok.success).toBe(true)
    expect(ok.data).toMatchObject({ city: 'Berlin', state: '', postal_code: '10115' })
    expect(messageFor(check('DE', { address_line1: 'Hauptstraße 5', city: 'Berlin', postal_code: '1011' }), 'postal_code')).toBe('invalidFormat')
    expect(messageFor(check('DE', { address_line1: 'Hauptstraße 5', city: 'Berlin', postal_code: '' }), 'postal_code')).toBe('Must not be empty')
  })

  it('United States: a listed state, stored by name, and a ZIP', () => {
    const ok = check('US', { address_line1: '1600 Amphitheatre Pkwy', city: 'Mountain View', state: 'ca', postal_code: '94043' })
    expect(ok.success).toBe(true)
    expect(ok.data).toMatchObject({ state: 'California', postal_code: '94043' })
    expect(messageFor(check('US', { address_line1: '1 Main St', city: 'Springfield', state: 'Narnia', postal_code: '62701' }), 'state')).toBe('invalidOption')
    expect(messageFor(check('US', { address_line1: '1 Main St', city: 'Springfield', state: '', postal_code: '62701' }), 'state')).toBe('Must not be empty')
    expect(messageFor(check('US', { address_line1: '1 Main St', city: 'Springfield', state: 'IL', postal_code: '6270' }), 'postal_code')).toBe('invalidFormat')
  })

  it('United Kingdom: postcode required, no region', () => {
    const ok = check('GB', { address_line1: '10 Downing Street', city: 'London', state: 'Greater London', postal_code: 'sw1a 2aa' })
    expect(ok.success).toBe(true)
    expect(ok.data).toMatchObject({ state: '', postal_code: 'SW1A 2AA' })
    expect(messageFor(check('GB', { address_line1: '10 Downing Street', city: 'London', postal_code: '12345' }), 'postal_code')).toBe('invalidFormat')
  })

  it('UAE: an emirate instead of a postcode', () => {
    const ok = check('AE', { address_line1: 'Sheikh Zayed Road', city: 'Dubai', state: 'Dubai', postal_code: '00000' })
    expect(ok.success).toBe(true)
    expect(ok.data).toMatchObject({ state: 'Dubai', postal_code: '' })
    expect(messageFor(check('AE', { address_line1: 'Sheikh Zayed Road', city: 'Dubai', state: '' }), 'state')).toBe('Must not be empty')
  })

  it('Singapore stores the country as the city; Ireland takes no Eircode', () => {
    expect(check('SG', { address_line1: '1 Raffles Place', postal_code: '048616' }).data).toMatchObject({ city: 'Singapore', postal_code: '048616' })
    expect(check('IE', { address_line1: '1 Main Street', city: 'Dublin' }).data).toMatchObject({ state: '', postal_code: '' })
  })
})
