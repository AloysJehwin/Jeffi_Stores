import { describe, it, expect } from 'vitest'
import { countryLocale } from '@/lib/ai/prompt-locale'

describe('countryLocale', () => {
  it("gives a country's usual currency, first zone and English", () => {
    expect(countryLocale('DE')).toEqual({ isIndia: false, country: 'Germany', currency: 'EUR', sign: '€', timeZone: 'Europe/Berlin', english: 'English' })
    expect(countryLocale('GB')).toMatchObject({ country: 'United Kingdom', currency: 'GBP', english: 'British English' })
  })

  it('is India for India, no code or an unknown one', () => {
    for (const code of ['IN', undefined, null, '', 'de', 'XX']) expect(countryLocale(code)).toMatchObject({ isIndia: true, country: 'India', currency: 'INR' })
  })
})
