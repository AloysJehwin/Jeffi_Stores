import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION } from '@jeffi/i18n'

const m = vi.hoisted(() => ({ settings: {} as Record<string, string>, gstEnabled: true, region: null as any, reads: 0 }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({
  queryMany: async (_sql: string, keys: string[]) => {
    m.reads++
    return keys.filter(k => k in m.settings).map(key => ({ key, value: m.settings[key] }))
  },
}))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ gstEnabled: m.gstEnabled }) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => m.region }))

import { exportTermsFor } from '@/lib/gst/export-type'

const DAY = new Date('2026-12-26T06:00:00Z')
const LUT = { business_lut_number: 'AD290326012345X', business_lut_year: '2026-27' }

beforeEach(() => {
  m.settings = {}
  m.gstEnabled = true
  m.region = INDIA_REGION
  m.reads = 0
})

describe('exportTermsFor', () => {
  it('knows no export inside India, however the country is written, and reads nothing for it', async () => {
    m.settings = LUT
    for (const a of [null, {}, { country: 'India' }, { country: 'IN' }, { country: 'india ' }, { country: 'United States', country_code: 'IN' }]) expect(await exportTermsFor(a, DAY)).toBeNull()
    expect(m.reads).toBe(0)
  })

  it('goes under the letter of undertaking while one holds, else with IGST', async () => {
    expect(await exportTermsFor({ country: 'US' }, DAY)).toEqual({ type: 'igst', lutNo: null })
    m.settings = LUT
    expect(await exportTermsFor({ country: 'United Kingdom' }, DAY)).toEqual({ type: 'lut', lutNo: 'AD290326012345X' })
    expect(await exportTermsFor({ country_code: 'DE' }, DAY)).toEqual({ type: 'lut', lutNo: 'AD290326012345X' })
    expect(await exportTermsFor({ country: 'Somewhere new' }, DAY)).toMatchObject({ type: 'lut' })
    m.settings = { ...LUT, business_lut_number: '' }
    expect(await exportTermsFor({ country: 'US' }, DAY)).toEqual({ type: 'igst', lutNo: null })
  })

  it('lets the letter run out at midnight after 31 March in India', async () => {
    m.settings = LUT
    expect(await exportTermsFor({ country: 'US' }, new Date('2027-03-31T18:29:00Z'))).toMatchObject({ type: 'lut' })
    expect(await exportTermsFor({ country: 'US' }, new Date('2027-03-31T18:31:00Z'))).toEqual({ type: 'igst', lutNo: null })
  })

  it('says nothing for a store abroad or one that charges no GST', async () => {
    m.settings = LUT
    m.gstEnabled = false
    expect(await exportTermsFor({ country: 'US' }, DAY)).toBeNull()
    m.gstEnabled = true
    m.region = { ...INDIA_REGION, country: 'DE', taxRegime: 'simple', isIndia: false }
    expect(await exportTermsFor({ country: 'US' }, DAY)).toBeNull()
  })
})
