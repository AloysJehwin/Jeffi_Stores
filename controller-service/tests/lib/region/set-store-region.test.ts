import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  money: ['orders', 'payments', 'cash_sales', 'invoices', 'quotations'],
  tenant: { id: 't-1', kind: 'store' } as { id: string; kind: string } | null,
  infra: { rds_endpoint: 'db.local', rds_port: 5432, rds_db: 'store', iam_auth: false, db_secret_ref: null } as Record<string, unknown> | null,
  regionRow: {} as Record<string, unknown>,
  withMoney: [] as string[],
  store: [] as { sql: string; params?: unknown[] }[],
  cp: [] as { sql: string; params?: unknown[] }[],
  clearHost: vi.fn(),
  clearRegion: vi.fn(),
  audit: vi.fn(async () => {}),
  subscribed: vi.fn(async (): Promise<string | null> => null),
  walletHeld: false,
}))
const cpQuery = async (sql: string, params?: unknown[]) => {
  m.cp.push({ sql, params })
  if (sql.includes('FROM tenant_infra')) return { rows: m.infra ? [m.infra] : [] }
  if (sql.includes('FROM tenants')) return { rows: [m.regionRow] }
  if (sql.includes('FROM tenant_wallets')) return { rows: m.walletHeld ? [{ '?column?': 1 }] : [] }
  return { rows: [] }
}

vi.mock('@/lib/tenant-registry', () => ({
  getTenant: async () => m.tenant,
  clearTenantCache: m.clearHost,
  controlPlanePool: () => ({ query: cpQuery, connect: async () => ({ query: cpQuery, release: () => {} }) }),
}))
vi.mock('@controller/lib/region/country-prices', () => ({ subscribedCurrency: m.subscribed }))
vi.mock('@/lib/region', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/region')>()), invalidateStoreRegionCache: m.clearRegion }))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: m.audit }))
vi.mock('@controller/lib/provisioning/tenant-admin-pool', () => ({
  withTenantAdminPool: async (_target: unknown, fn: (pool: unknown) => unknown) =>
    fn({
      connect: async () => ({
        release: () => {},
        query: async (sql: string, params?: unknown[]) => {
          m.store.push({ sql, params })
          if (sql.includes('to_regclass')) return { rows: m.money.map(t => ({ t })) }
          if (sql.startsWith('SELECT EXISTS')) return { rows: [Object.fromEntries(m.money.map(t => [t, m.withMoney.includes(t)]))] }
          return { rows: [] }
        },
      }),
    }),
}))

import { INDIA_REGION, REGION_KEYS } from '@/lib/region'
import { nextRegion, resyncStoreRegion, setStoreRegion } from '@controller/lib/region/set-store-region'

const DE = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none' as const, fyStartMonth: 1, isIndia: false }
const US = { ...DE, country: 'US', currency: 'USD', timeZone: 'America/New_York' }
const actor = { id: 'u-1', email: 'ops@example.com' }
const storeSql = () => m.store.map(q => q.sql)
const tenantsUpdate = () => m.cp.find(q => q.sql.startsWith('UPDATE tenants'))

beforeEach(() => {
  vi.clearAllMocks()
  m.tenant = { id: 't-1', kind: 'store' }
  m.infra = { rds_endpoint: 'db.local', rds_port: 5432, rds_db: 'store', iam_auth: false, db_secret_ref: null }
  m.regionRow = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }
  m.withMoney = []
  m.store = []
  m.cp = []
  m.subscribed.mockResolvedValue(null)
  m.walletHeld = false
})

describe('nextRegion', () => {
  it('keeps India to its one answer for each field', () => {
    expect(nextRegion(DE, { country: 'in' })).toEqual(INDIA_REGION)
    expect(nextRegion(INDIA_REGION, { currency: INDIA_REGION.currency, fyStartMonth: INDIA_REGION.fyStartMonth })).toEqual(INDIA_REGION)
    expect(nextRegion(INDIA_REGION, { currency: 'USD' })).toEqual({ field: 'currency' })
    expect(nextRegion(INDIA_REGION, { taxRegime: 'none' })).toEqual({ field: 'taxRegime' })
  })

  it('starts a new country from its own currency and zone', () => {
    const fr = nextRegion(DE, { country: 'FR' })
    expect(fr).toMatchObject({ country: 'FR', currency: 'EUR', isIndia: false })
    expect(nextRegion(INDIA_REGION, { country: 'DE' })).toMatchObject({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin' })
  })

  it('keeps a zone in the country table spelling, and only one of the country', () => {
    expect(nextRegion(US, { timeZone: 'AMERICA/CHICAGO' })).toMatchObject({ timeZone: 'America/Chicago' })
    expect(nextRegion(DE, { timeZone: 'Asia/Tokyo' })).toEqual({ field: 'timeZone' })
    // A zone the store already has stays, even when the table lacks it.
    expect(nextRegion({ ...DE, timeZone: 'UTC' }, { timeZone: 'UTC', currency: 'CHF' })).toMatchObject({ timeZone: 'UTC', currency: 'CHF' })
  })

  it.each([
    [{ country: 'ZZ' }, 'country'],
    [{ currency: 'XXX' }, 'currency'],
    [{ timeZone: 'Mars/Base' }, 'timeZone'],
    [{ taxRegime: 'in_gst' as const }, 'taxRegime'],
    [{ fyStartMonth: 13 }, 'fyStartMonth'],
  ])('refuses %o', (patch, field) => {
    expect(nextRegion(DE, patch)).toEqual({ field })
  })
})

describe('setStoreRegion', () => {
  it('refuses a currency change once the store has a money row, and writes nothing', async () => {
    m.withMoney = ['orders']
    expect(await setStoreRegion('t-1', { currency: 'USD' }, actor)).toEqual({ ok: false, status: 409, code: 'locked', tables: ['orders'] })
    expect(storeSql().some(s => s.startsWith('LOCK TABLE'))).toBe(true)
    expect(storeSql().some(s => s.includes('INSERT INTO site_settings'))).toBe(false)
    expect(tenantsUpdate()).toBeUndefined()
    expect(m.audit).not.toHaveBeenCalled()
  })

  it('refuses a country change the same way', async () => {
    m.withMoney = ['invoices']
    expect(await setStoreRegion('t-1', { country: 'FR' }, actor)).toMatchObject({ ok: false, code: 'locked', tables: ['invoices'] })
  })

  it('takes a time zone change on a locked store', async () => {
    m.withMoney = ['orders']
    m.regionRow = { country: 'US', currency: 'USD', time_zone: 'America/New_York', tax_regime: 'none', fy_start_month: 1 }
    const r = await setStoreRegion('t-1', { timeZone: 'America/Chicago' }, actor)
    expect(r).toMatchObject({ ok: true, provisioned: true, region: { ...US, timeZone: 'America/Chicago' } })
    expect(storeSql().some(s => s.startsWith('LOCK TABLE'))).toBe(false)
    const write = m.store.find(q => q.sql.includes('INSERT INTO site_settings'))!
    const [keys, values] = write.params as [string[], string[]]
    expect(values[keys.indexOf(REGION_KEYS.timeZone)]).toBe('America/Chicago')
    expect(tenantsUpdate()!.params).toEqual(['t-1', 'US', 'USD', 'America/Chicago', 'none', 1])
    expect(m.clearHost).toHaveBeenCalled()
    expect(m.clearRegion).toHaveBeenCalled()
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'region_changed', entityId: 't-1', actorId: 'u-1' }))
  })

  it('changes the country before the first sale', async () => {
    const r = await setStoreRegion('t-1', { country: 'FR' }, actor)
    expect(r).toMatchObject({ ok: true, region: { country: 'FR', currency: 'EUR' } })
    expect(storeSql()).toEqual(expect.arrayContaining([expect.stringMatching(/^LOCK TABLE/)]))
    expect(tenantsUpdate()!.params?.[1]).toBe('FR')
  })

  it('keeps the country while a running subscription or money in a wallet of its own currency holds it, writing nothing', async () => {
    m.subscribed.mockResolvedValue('EUR')
    expect(await setStoreRegion('t-1', { country: 'FR' }, actor)).toEqual({ ok: false, status: 409, code: 'billing', reason: 'subscription' })
    expect(m.subscribed).toHaveBeenCalledWith('t-1')
    m.subscribed.mockResolvedValue(null)
    m.walletHeld = true
    expect(await setStoreRegion('t-1', { country: 'FR' }, actor)).toEqual({ ok: false, status: 409, code: 'billing', reason: 'wallet' })
    expect(m.cp.find(q => q.sql.includes('FROM tenant_wallets'))!.sql).toContain('shown_currency IS NOT NULL AND balance <> 0')
    expect(m.store).toEqual([])
    expect(tenantsUpdate()).toBeUndefined()
    expect(m.audit).not.toHaveBeenCalled()

    // Anything but the country still changes.
    expect(await setStoreRegion('t-1', { timeZone: 'Europe/Berlin', fyStartMonth: 4 }, actor)).toMatchObject({ ok: true })
    expect(m.cp.some(q => q.sql.includes('tenant_price_sets'))).toBe(false)
  })

  it("starts a new country afresh: the wallet's currency, its rate and the fixed version go with the tenants row", async () => {
    expect(await setStoreRegion('t-1', { country: 'FR' }, actor)).toMatchObject({ ok: true, region: { country: 'FR' } })
    const step = m.cp.map(q => q.sql).filter(s => !s.includes('SELECT'))
    expect(step).toEqual([
      'BEGIN',
      expect.stringMatching(/^UPDATE tenants SET country/),
      expect.stringContaining('UPDATE tenant_wallets SET shown_currency = NULL, per_inr = NULL, price_set_id = NULL'),
      'DELETE FROM tenant_price_sets WHERE tenant_id = $1',
      'COMMIT',
    ])
    expect(m.cp.find(q => q.sql.startsWith('UPDATE tenant_wallets'))!.params).toEqual(['t-1'])
  })

  it('saves to the tenants row alone before provisioning', async () => {
    m.infra = null
    expect(await setStoreRegion('t-1', { currency: 'USD' }, actor)).toMatchObject({ ok: true, provisioned: false, region: { currency: 'USD' } })
    expect(m.store).toEqual([])
    expect(tenantsUpdate()!.params?.[2]).toBe('USD')
  })

  it('leaves Jeffi Stores and unknown stores alone', async () => {
    m.tenant = { id: 't-1', kind: 'flagship' }
    expect(await setStoreRegion('t-1', { timeZone: 'Europe/Paris' }, actor)).toEqual({ ok: false, status: 409, code: 'flagship' })
    m.tenant = null
    expect(await setStoreRegion('t-1', { timeZone: 'Europe/Paris' }, actor)).toEqual({ ok: false, status: 404, code: 'not_found' })
    expect(tenantsUpdate()).toBeUndefined()
  })

  it('400s a field it cannot take', async () => {
    expect(await setStoreRegion('t-1', { timeZone: 'Mars/Base' }, actor)).toEqual({ ok: false, status: 400, code: 'invalid', field: 'timeZone' })
  })
})

describe('resyncStoreRegion', () => {
  it('writes the tenants row back into the store settings', async () => {
    expect(await resyncStoreRegion('t-1', actor)).toMatchObject({ ok: true, region: DE, provisioned: true })
    const write = m.store.find(q => q.sql.includes('INSERT INTO site_settings'))!
    const [keys, values] = write.params as [string[], string[]]
    expect(Object.fromEntries(keys.map((k, i) => [k, values[i]]))).toEqual({
      [REGION_KEYS.country]: 'DE',
      [REGION_KEYS.currency]: 'EUR',
      [REGION_KEYS.timeZone]: 'Europe/Berlin',
      [REGION_KEYS.taxRegime]: 'none',
      [REGION_KEYS.fyStartMonth]: '1',
    })
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'region_resynced' }))
  })

  it('never copies GST to a store outside India', async () => {
    m.regionRow = { ...m.regionRow, tax_regime: 'in_gst' }
    expect(await resyncStoreRegion('t-1')).toMatchObject({ ok: true, region: { country: 'DE', taxRegime: 'none' } })
    expect(m.audit).not.toHaveBeenCalled()
  })
})
