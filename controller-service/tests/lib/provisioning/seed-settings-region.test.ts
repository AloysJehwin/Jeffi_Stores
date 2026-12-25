import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), city: vi.fn(), store: vi.fn(), regionRow: null as Record<string, unknown> | null, profile: undefined as Record<string, unknown> | undefined, pan: undefined as string | undefined }))
vi.mock('@/lib/tenant-registry', () => ({
  getTenant: async () => ({ slug: 'muster', display_name: 'Muster', s3_bucket: null }),
  getKyc: async () => ({ business_name: 'Muster Handel', business_address: 'Hauptstrasse 1, 560001', gst_number: null, mobile: '9876543210', store_profile: m.profile, pan: m.pan }),
  getOwnerById: async () => ({ email: 'o@muster.test' }),
  getTenantBankAccount: async () => ({ account_number: '1234567890', ifsc: 'HDFC0000001', holder_name: 'Muster' }),
  getOwnerBankAccount: async () => null,
  getTenantWarehouse: async () => ({ originPincode: '560001', sellerPhone: '9876543210' }),
  controlPlanePool: () => ({ query: m.query }),
}))
vi.mock('@/lib/shipping/delhivery', () => ({ checkPincodeServiceability: m.city }))
vi.mock('@controller/lib/provisioning/tenant-admin-pool', () => ({
  withTenantAdminPool: async (_target: unknown, fn: (pool: unknown) => unknown) => fn({ connect: async () => ({ query: m.store, release: () => {} }) }),
}))

import { buildSeedSettings, seedTenantSiteSettings } from '@controller/lib/provisioning/seed-settings'
import { INDIA_REGION, REGION_KEYS } from '@/lib/region'

const indianKey = (k: string) => k.startsWith('bank_') || k.startsWith('delhivery_') || k === 'business_state_code'

describe('buildSeedSettings: the store region', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    m.profile = undefined
    m.pan = undefined
    m.query.mockImplementation(async (sql: string) => ({ rows: sql.includes('FROM tenants') && m.regionRow ? [m.regionRow] : [] }))
    m.city.mockResolvedValue({ district: 'Bengaluru' })
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ BANK: 'HDFC Bank', BRANCH: 'Main' }) })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('gives a German store its region and none of the Indian keys', async () => {
    m.regionRow = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(Object.keys(s).filter(indianKey)).toEqual([])
    expect(s[REGION_KEYS.country]).toBe('DE')
    expect(s[REGION_KEYS.currency]).toBe('EUR')
    expect(s[REGION_KEYS.timeZone]).toBe('Europe/Berlin')
    expect(s[REGION_KEYS.taxRegime]).toBe('none')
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

  it("keeps a German store's postcode from the Store step", async () => {
    m.regionRow = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }
    m.profile = { address: 'Hauptstrasse 1', city: 'Berlin', pincode: '10115' }
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(s).toMatchObject({ business_address: 'Hauptstrasse 1, 10115 Berlin, Germany', business_city: 'Berlin', business_pincode: '10115' })
  })

  it('keeps only a six-digit PIN code from the Store step of an Indian store', async () => {
    m.regionRow = null
    m.profile = { address: 'MG Road 1', city: 'Bengaluru', state: 'Karnataka', pincode: '10115' }
    expect((await buildSeedSettings('t-1', 'o-1')).business_pincode).toBe('560001')
    m.profile = { ...m.profile, pincode: '560038' }
    expect((await buildSeedSettings('t-1', 'o-1')).business_pincode).toBe('560038')
  })

  it('carries the register number and the tax ID of a store abroad into its legal notice keys', async () => {
    m.regionRow = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }
    m.pan = 'DE123456789'
    m.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('FROM tenants') ? [m.regionRow] : sql.includes('tenant_compliance_documents') ? [{ doc_number: ' HRB 12345 ' }] : [],
    }))
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(s).toMatchObject({ business_reg_number: 'HRB 12345', business_vat_id: 'DE123456789' })
    const [sql, params] = m.query.mock.calls.find(c => String(c[0]).includes('tenant_compliance_documents'))!
    expect(sql).toContain(`doc_type = 'business_reg' AND status <> 'rejected'`)
    expect(params).toEqual(['t-1'])
  })

  it('keeps a tax ID the sign-up did not ask as a VAT number out of the VAT key', async () => {
    m.regionRow = { country: 'US', currency: 'USD', time_zone: 'America/Chicago', tax_regime: 'none', fy_start_month: 1 }
    m.pan = '123456789'
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(s).not.toHaveProperty('business_vat_id')
  })

  it('leaves both keys out abroad when neither was given', async () => {
    m.regionRow = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }
    m.pan = ''
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(s).not.toHaveProperty('business_reg_number')
    expect(s).not.toHaveProperty('business_vat_id')
  })

  it('never makes the PAN of an Indian store a VAT number', async () => {
    m.regionRow = null
    m.pan = 'ABCDE1234F'
    const s = await buildSeedSettings('t-1', 'o-1')
    expect(s).not.toHaveProperty('business_vat_id')
    expect(s).not.toHaveProperty('business_reg_number')
    expect(m.query.mock.calls.filter(c => String(c[0]).includes('tenant_compliance_documents'))).toEqual([])
  })

  it('prices the starter catalogue as entered in a store abroad, once its settings name the country', async () => {
    m.store.mockImplementation(async (sql: string) => (sql.includes('to_regprocedure') ? { rows: [{ ready: true }] } : { rows: [], rowCount: 1 }))
    m.regionRow = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }
    await seedTenantSiteSettings('t-1', 'o-1', { endpoint: 'db.local' } as any)
    const calls = m.store.mock.calls
    const reprice = calls.findIndex(c => c[0] === 'SELECT public.reprice_as_entered()')
    expect(reprice).toBeGreaterThan(calls.findIndex(c => c[1]?.[0] === REGION_KEYS.country))
    expect(calls.findIndex(c => c[0] === 'COMMIT')).toBeGreaterThan(reprice)
  })

  it('leaves the prices of an Indian store alone', async () => {
    m.store.mockResolvedValue({ rows: [], rowCount: 1 })
    m.regionRow = null
    await seedTenantSiteSettings('t-1', 'o-1', { endpoint: 'db.local' } as any)
    expect(m.store.mock.calls.filter(c => String(c[0]).includes('reprice_as_entered'))).toEqual([])
  })
})
