import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const db = vi.hoisted(() => ({ tenant: {} as Record<string, unknown>, infra: {} as Record<string, string> }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({
    query: async (sql: string, params: string[]) => {
      if (sql.startsWith('INSERT INTO platform_infra')) return ((db.infra[params[0]] = params[1]), { rows: [] })
      if (sql.includes('platform_infra')) return { rows: db.infra[params[0]] === undefined ? [] : [{ value: db.infra[params[0]] }] }
      return { rows: [db.tenant] }
    },
  }),
}))

const audit = vi.hoisted(() => ({ controllerAudit: vi.fn() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { topupAmounts } from '@/lib/billing/topup-amounts'
import { exportLut, exportLuts, lutFor, saveExportLut } from '@controller/lib/region/billing-settings'
import { intlBillingEnabled, platformPay } from '@controller/lib/region/intl-billing'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'

beforeEach(() => {
  db.tenant = { country: 'DE' }
  db.infra = {}
})
afterEach(() => vi.unstubAllEnvs())

describe('how a store pays Jeffi', () => {
  it('a store abroad does not pay online until the switch is on; India always does', async () => {
    expect(await platformPay('t-1')).toBe('ask')
    vi.stubEnv('INTL_BILLING_ENABLED', 'true')
    expect(await platformPay('t-1')).toBe('card')
    db.infra = { intl_billing_enabled: 'false' }
    expect(await platformPay('t-1')).toBe('ask')
    for (const country of [null, 'IN']) {
      db.tenant = { country }
      expect(await platformPay('t-1')).toBe('india')
    }
  })

  it('the switch for payments and the one for sign-ups are two switches', async () => {
    vi.stubEnv('INTL_SIGNUPS_ENABLED', 'true')
    expect([await intlSignupsEnabled(), await intlBillingEnabled()]).toEqual([true, false])
    db.infra = { intl_signups_enabled: 'false', intl_billing_enabled: ' TRUE ' }
    expect([await intlSignupsEnabled(), await intlBillingEnabled()]).toEqual([false, true])
  })

  it('GST goes on top of a top-up in India only', () => {
    expect(topupAmounts(1000)).toEqual({ credit: 1000, gst: 180, total: 1180 })
    expect(topupAmounts(1000, false)).toEqual({ credit: 1000, gst: 0, total: 1000 })
  })
})

describe('the letters of undertaking', () => {
  const founder = { id: 'u-0', email: 'founder@example.test' }

  it('keeps one per financial year: saving one keeps the others, an older single letter counts for its year', async () => {
    db.infra = { export_lut: JSON.stringify({ number: 'AD330425000999X', year: '2025-26' }) }
    expect(await saveExportLut({ number: ' ad330426000123x ', year: '2026-27' }, founder)).toEqual({ number: 'AD330426000123X', year: '2026-27' })
    expect(await exportLuts()).toEqual({ '2025-26': 'AD330425000999X', '2026-27': 'AD330426000123X' })
    // A charge on 31 March is under the letter of the year that ends that day.
    expect(await exportLut('2026-03-31')).toEqual({ number: 'AD330425000999X', year: '2025-26' })
    expect(await lutFor('2026-04-01')).toBe('AD330426000123X')
  })

  it("an empty number removes its year's letter only", async () => {
    db.infra = { export_lut: JSON.stringify({ letters: { '2025-26': 'AD330425000999X', '2026-27': 'AD330426000123X' } }) }
    expect(await saveExportLut({ number: '', year: '2025-26' }, founder)).toBeNull()
    expect(JSON.parse(db.infra.export_lut)).toEqual({ letters: { '2026-27': 'AD330426000123X' } })
    expect(await lutFor('2026-03-31')).toBeNull()
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'export_lut', summary: 'No LUT for 2025-26: its export invoices wait' }))
    db.infra = { export_lut: 'not json' }
    expect(await exportLuts()).toEqual({})
  })
})
