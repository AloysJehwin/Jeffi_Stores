import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), city: vi.fn(), regionRow: null as Record<string, unknown> | null }))
vi.mock('@/lib/tenant-registry', () => ({
  getTenant: async () => ({ slug: 'muster', display_name: 'Muster', s3_bucket: null }),
  getKyc: async () => ({ business_name: 'Muster Handel', business_address: 'Hauptstrasse 1, 560001', gst_number: null, mobile: '9876543210' }),
  getOwnerById: async () => ({ email: 'o@muster.test' }),
  getTenantBankAccount: async () => ({ account_number: '1234567890', ifsc: 'HDFC0000001', holder_name: 'Muster' }),
  getOwnerBankAccount: async () => null,
  getTenantWarehouse: async () => ({ originPincode: '560001', sellerPhone: '9876543210' }),
  controlPlanePool: () => ({ query: m.query }),
}))
vi.mock('@/lib/shipping/delhivery', () => ({ checkPincodeServiceability: m.city }))

import { buildSeedSettings } from '@controller/lib/provisioning/seed-settings'
import { INDIA_REGION, REGION_KEYS } from '@/lib/region'

const indianKey = (k: string) => k.startsWith('bank_') || k.startsWith('delhivery_') || k === 'business_state_code'

describe('buildSeedSettings: the store region', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    m.query.mockImplementation(async (sql: string) => ({ rows: sql.includes('FROM tenants') && m.regionRow ? [m.regionRow] : [] }))
    m.city.mockResolvedValue({ district: 'Bengaluru' })
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ BANK: 'HDFC Bank', BRANCH: 'Main' }) })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('gives a German store its region and none of the Indian keys', async () => {
    m.regionRow = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'simple', fy_start_month: 1 }
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(Object.keys(s).filter(indianKey)).toEqual([])
    expect(s[REGION_KEYS.country]).toBe('DE')
    expect(s[REGION_KEYS.currency]).toBe('EUR')
    expect(s[REGION_KEYS.timeZone]).toBe('Europe/Berlin')
    expect(s[REGION_KEYS.taxRegime]).toBe('simple')
    expect(s[REGION_KEYS.fyStartMonth]).toBe('1')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(m.city).not.toHaveBeenCalled()
  })

  it('keeps every Indian key for an Indian store and adds the India region', async () => {
    m.regionRow = null
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(s).toMatchObject({ business_state_code: '29', bank_ifsc: 'HDFC0000001', bank_name: 'HDFC Bank', delhivery_origin_pincode: '560001' })
    expect(s[REGION_KEYS.country]).toBe(INDIA_REGION.country)
    expect(s[REGION_KEYS.currency]).toBe(INDIA_REGION.currency)
    expect(s[REGION_KEYS.fyStartMonth]).toBe(String(INDIA_REGION.fyStartMonth))
  })
})
