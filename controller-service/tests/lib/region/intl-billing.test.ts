import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const db = vi.hoisted(() => ({ tenant: {} as Record<string, unknown>, infra: {} as Record<string, string> }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({
    query: async (sql: string, params: string[]) => {
      if (sql.includes('platform_infra')) return { rows: db.infra[params[0]] === undefined ? [] : [{ value: db.infra[params[0]] }] }
      return { rows: [db.tenant] }
    },
  }),
}))

import { topupAmounts } from '@/lib/billing/topup-amounts'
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
