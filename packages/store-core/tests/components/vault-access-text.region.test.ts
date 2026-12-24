import { describe, it, expect } from 'vitest'
import { accessText } from '@/components/vault/access-text'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The expiry reads on the store's clock: 20:00 UTC on 31 Dec is 1 Jan in India and still 31 Dec in Berlin.
const t = (key: string, values?: Record<string, string>) => (values ? `${key}:${values.date}` : key)
const expires = '2026-12-31T20:00:00Z'
const now = Date.parse('2026-06-01T00:00:00Z')

describe('accessText by store zone', () => {
  it('an Indian store dates the expiry on India time, as with no zone given', () => {
    expect(accessText(t, 'en', expires, INDIA_REGION.timeZone, now)).toBe('vault.access.until:1 Jan 2027')
    expect(accessText(t, 'en', expires, undefined, now)).toBe('vault.access.until:1 Jan 2027')
  })

  it('a German store dates it on Berlin time', () => {
    expect(accessText(t, 'en', expires, defaultsForCountry('DE').timeZone, now)).toBe('vault.access.until:31 Dec 2026')
  })

  it('lifetime and expired access need no date in either store', () => {
    expect(accessText(t, 'en', null, defaultsForCountry('DE').timeZone, now)).toBe('vault.access.lifetime')
    expect(accessText(t, 'en', '2026-01-01T00:00:00Z', defaultsForCountry('DE').timeZone, now)).toBe('vault.access.expired')
  })
})
