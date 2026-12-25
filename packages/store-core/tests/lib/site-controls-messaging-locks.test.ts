import { vi, describe, it, expect, beforeEach } from 'vitest'

const ON = [{ key: 'feature_sms_enabled', value: 'true' }, { key: 'feature_whatsapp_enabled', value: 'true' }]
let settings = ON
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => settings) }))
vi.mock('next/headers', () => ({ headers: async () => ({ get: () => null }) }))
let tenantId: string | null = 't-1'
vi.mock('@/lib/tenancy/tenant-context', () => ({
  getCurrentTenant: () => (tenantId ? { tenantId, slug: 'acme', displayName: 'Acme' } : null),
  resolveTenantId: async () => tenantId,
  billingTenantId: async () => {
    if (tenantId === 'fail') throw new Error('no tenant')
    return tenantId ?? '00000000-0000-0000-0000-000000000000'
  },
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [{ own_delhivery: true }] }) }) }))
vi.mock('@/lib/auth/plan-gate', () => ({ getTenantPlan: async () => ({ scopes: new Set(['inventory:read', 'campaigns:read']) }) }))
const messagingEntitlement = vi.fn()
vi.mock('@/lib/billing/messaging-addon', () => ({ messagingEntitlement: (...a: unknown[]) => messagingEntitlement(...a) }))
const customerReach = vi.fn()
vi.mock('@/lib/messaging/tenant-senders', () => ({ customerReach: (...a: unknown[]) => customerReach(...a) }))

import { getSiteControls, invalidateSiteControlsCache } from '@/lib/catalog/site-controls'

beforeEach(() => {
  tenantId = 't-1'
  settings = ON
  invalidateSiteControlsCache()
  messagingEntitlement.mockReset()
  customerReach.mockReset().mockResolvedValue({ sms: ['DE'], whatsapp: ['DE', 'FR'] })
})

describe('site-controls SMS & WhatsApp add-on locks', () => {
  it('forces a locked channel off and says why', async () => {
    messagingEntitlement.mockResolvedValue({ sms: 'addon', whatsapp: 'number' })
    const c = await getSiteControls()
    expect(c.flags.smsEnabled).toBe(false)
    expect(c.flags.whatsappEnabled).toBe(false)
    expect(c.locks).toEqual({ sms: 'addon', whatsapp: 'number', push: 'app' })
  })

  it('leaves an entitled channel on the stored switch', async () => {
    messagingEntitlement.mockResolvedValue({ sms: 'ok', whatsapp: 'addon' })
    const c = await getSiteControls()
    expect(c.flags.smsEnabled).toBe(true)
    expect(c.flags.whatsappEnabled).toBe(false)
    expect(c.locks).toEqual({ whatsapp: 'addon', push: 'app' })
  })

  it('reads the flagship like any store', async () => {
    tenantId = null
    messagingEntitlement.mockResolvedValue({ sms: 'ok', whatsapp: 'ok' })
    const c = await getSiteControls()
    expect(c.locks).toEqual({})
    expect(c.flags.smsEnabled).toBe(true)
    expect(messagingEntitlement).toHaveBeenCalledWith('00000000-0000-0000-0000-000000000000', expect.anything())
  })

  it('locks both channels when the tenant cannot be resolved', async () => {
    tenantId = 'fail'
    const c = await getSiteControls()
    expect(c.locks).toMatchObject({ sms: 'addon', whatsapp: 'addon' })
    expect(c.flags.smsEnabled).toBe(false)
    expect(c.flags.whatsappEnabled).toBe(false)
  })
})

describe("the countries a store's own numbers reach", () => {
  const GERMANY = { key: 'store_country', value: 'DE' }

  it('is told abroad, where the switches themselves read off', async () => {
    settings = [...ON, GERMANY]
    messagingEntitlement.mockResolvedValue({ sms: 'ok', whatsapp: 'ok' })
    const c = await getSiteControls()
    expect(c.reach).toEqual({ sms: ['DE'], whatsapp: ['DE', 'FR'] })
    expect(c.flags).toMatchObject({ smsEnabled: false, whatsappEnabled: false })
  })

  it('leaves out a channel that is switched off or not paid for', async () => {
    settings = [{ key: 'feature_sms_enabled', value: 'false' }, ON[1], GERMANY]
    messagingEntitlement.mockResolvedValue({ sms: 'ok', whatsapp: 'addon' })
    expect((await getSiteControls()).reach).toEqual({ sms: [], whatsapp: [] })
  })

  it('is not asked for in India', async () => {
    messagingEntitlement.mockResolvedValue({ sms: 'ok', whatsapp: 'ok' })
    expect(await getSiteControls()).not.toHaveProperty('reach')
    expect(customerReach).not.toHaveBeenCalled()
  })
})
