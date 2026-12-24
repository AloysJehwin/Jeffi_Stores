import { describe, expect, it } from 'vitest'
import { birthDateOptional, crossesCustoms, isEuropeanStore, minReturnDays } from '../../client/src/lib/europe'

// The app's copy of store-core's Europe rules.
describe('isEuropeanStore', () => {
  it('covers the EU, the EEA states outside it and the UK', () => {
    for (const code of ['DE', 'FR', 'AT', 'IE', 'NL', 'GB', 'NO', 'IS', 'LI']) expect(isEuropeanStore(code)).toBe(true)
    expect(isEuropeanStore(' de ')).toBe(true)
  })
  it('leaves out India, the US, other countries and a missing country', () => {
    for (const code of ['IN', 'US', 'AE', 'CH', 'CA']) expect(isEuropeanStore(code)).toBe(false)
    for (const none of ['', null, undefined]) expect(isEuropeanStore(none)).toBe(false)
  })
})

describe('the shopper rules in Europe', () => {
  it('gives 14 days to return goods there and sets no minimum elsewhere', () => {
    expect(['DE', 'GB', 'NO'].map(c => minReturnDays(c))).toEqual([14, 14, 14])
    expect(['IN', 'US', '', null, undefined].map(c => minReturnDays(c))).toEqual([0, 0, 0, 0, 0])
  })
  it('makes a birth date optional only there', () => {
    expect(birthDateOptional('DE')).toBe(true)
    expect(birthDateOptional('IN')).toBe(false)
  })
})

describe('crossesCustoms', () => {
  it('stays inside a country or inside the EU', () => {
    expect(crossesCustoms('DE', 'DE')).toBe(false)
    expect(crossesCustoms('DE', 'fr')).toBe(false)
    expect(crossesCustoms('', 'FR')).toBe(false)
    expect(crossesCustoms('DE', '')).toBe(false)
  })
  it('crosses into or out of the EU, and between other countries', () => {
    expect(crossesCustoms('DE', 'CH')).toBe(true)
    expect(crossesCustoms('DE', 'GB')).toBe(true)
    expect(crossesCustoms('GB', 'FR')).toBe(true)
    expect(crossesCustoms('US', 'CA')).toBe(true)
  })
})
