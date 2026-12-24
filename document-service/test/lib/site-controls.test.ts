import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@jeffi/tenancy', () => ({ queryMany: vi.fn(), currentTenant: vi.fn(() => null), controlPlanePool: vi.fn() }))

import { queryMany } from '@jeffi/tenancy'
import { getFeatureFlags, getSiteControls, invalidateSiteControlsCache, maskIndiaOnlyFlags } from '../../src/lib/site-controls'

const rows = (o: Record<string, string>) => Object.entries(o).map(([key, value]) => ({ key, value }))
const SWITCHES_ON = {
  feature_razorpay_enabled: 'true',
  feature_cod_enabled: 'true',
  feature_gst_enabled: 'true',
  feature_sms_enabled: 'true',
  feature_whatsapp_enabled: 'true',
  feature_subscriptions_enabled: 'true',
}
// Each region setting stands alone (parseStoreRegion): a German store saves its currency and zone with its country.
const GERMANY = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }
const INDIA_ONLY_OFF = {
  razorpayEnabled: false,
  codEnabled: false,
  gstEnabled: false,
  smsEnabled: false,
  whatsappEnabled: false,
  subscriptionsEnabled: false,
  digitalProductsEnabled: false,
}

beforeEach(() => {
  vi.mocked(queryMany).mockReset()
  invalidateSiteControlsCache()
})

describe('the store region in the site controls', () => {
  it('reads the region with the rest of the settings: India keeps its switches, Germany reads them off', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce(rows(SWITCHES_ON))
    const india = await getSiteControls()
    expect(vi.mocked(queryMany).mock.calls[0][1]?.[0]).toEqual(expect.arrayContaining(['store_country', 'tax_regime']))
    expect(india.region).toMatchObject({ country: 'IN', isIndia: true, currency: 'INR', taxRegime: 'in_gst' })
    expect(india.flags).toMatchObject({ razorpayEnabled: true, codEnabled: true, gstEnabled: true, smsEnabled: true, whatsappEnabled: true })

    invalidateSiteControlsCache()
    vi.mocked(queryMany).mockResolvedValueOnce(rows({ ...SWITCHES_ON, ...GERMANY }))
    const de = await getSiteControls()
    expect(de.region).toMatchObject({ country: 'DE', isIndia: false, currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none' })
    expect(de.flags).toMatchObject(INDIA_ONLY_OFF)
    expect(await getFeatureFlags()).toMatchObject({ gstEnabled: false })
  })

  it('a failed read keeps the last region known, so a store abroad never gets India\'s switches back', async () => {
    vi.mocked(queryMany).mockResolvedValueOnce(rows({ ...SWITCHES_ON, ...GERMANY }))
    await getSiteControls()
    invalidateSiteControlsCache()
    vi.mocked(queryMany).mockRejectedValueOnce(new Error('db down'))
    const failed = await getSiteControls()
    expect(failed.region.country).toBe('DE')
    expect(failed.flags).toMatchObject({ codEnabled: false, smsEnabled: false, whatsappEnabled: false })

    vi.mocked(queryMany).mockResolvedValueOnce(rows(SWITCHES_ON))
    await getSiteControls()
    invalidateSiteControlsCache()
    vi.mocked(queryMany).mockRejectedValueOnce(new Error('db down'))
    const indiaFailed = await getSiteControls()
    expect(indiaFailed.region.isIndia).toBe(true)
    expect(indiaFailed.flags.codEnabled).toBe(true)
  })
})

describe('maskIndiaOnlyFlags', () => {
  it('leaves an Indian store alone and turns the India-only switches off abroad without touching the input', () => {
    const flags = { gstEnabled: true, codEnabled: true, inventoryValidationEnabled: true } as any
    expect(maskIndiaOnlyFlags(flags, { isIndia: true })).toBe(flags)
    expect(maskIndiaOnlyFlags(flags, { isIndia: false })).toMatchObject({ ...INDIA_ONLY_OFF, inventoryValidationEnabled: true })
    expect(flags.gstEnabled).toBe(true)
  })
})
