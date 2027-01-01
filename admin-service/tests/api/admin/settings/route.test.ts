import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))
vi.mock('@/lib/shipping/delivery-settings', () => ({ invalidateDeliverySettingsCache: vi.fn() }))
vi.mock('@/lib/loyalty/settings', () => ({ getLoyaltySettings: vi.fn() }))
vi.mock('@/lib/loyalty/reconcile', () => ({ reconcileLoyaltyUntilDone: vi.fn() }))
vi.mock('@/lib/i18n/content/site-content', () => ({ trackSettingTranslations: vi.fn(async () => async () => {}) }))
const region = vi.hoisted(() => ({ current: null as any }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: vi.fn(async () => region.current ?? INDIA_REGION) }
})

const numbers = vi.hoisted(() => ({ reach: { sms: [] as string[], whatsapp: [] as string[] } }))
const pushStock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/marketplace/stock', () => ({ pushStockAfterOrderEvent: pushStock }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ customerReach: vi.fn(async () => numbers.reach) }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/tenancy/tenant-context')>()), billingTenantId: vi.fn(async () => 't-de') }))

import { PATCH } from '@admin/app/api/(admin)/admin/settings/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query } from '@/lib/shared/db'
import { invalidateDeliverySettingsCache } from '@/lib/shipping/delivery-settings'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { reconcileLoyaltyUntilDone } from '@/lib/loyalty/reconcile'
import { trackSettingTranslations } from '@/lib/i18n/content/site-content'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { defaultsForCountry } from '@/lib/region/store-region'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQuery = vi.mocked(query)
const mockInvalidate = vi.mocked(invalidateDeliverySettingsCache)

const admin = { adminId: 'a1', username: 'admin', role: 'super_admin', scopes: ['settings'] }

function makeRequest(body: object) {
  return new NextRequest('http://localhost/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('PATCH /api/admin/settings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await PATCH(makeRequest({ key: 'min_order_amount', value: '100' }))
    expect(res.status).toBe(401)
    expect((await res.json()).error).toMatch(/unauthorized/i)
  })

  it('sends the sales channels their numbers when stock validation is switched, and only then', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [] } as any)
    expect((await PATCH(makeRequest({ key: 'min_order_amount', value: '100' }))).status).toBe(200)
    expect(pushStock).not.toHaveBeenCalled()
    expect((await PATCH(makeRequest({ key: 'feature_inventory_validation_enabled', value: 'false' }))).status).toBe(200)
    expect(pushStock).toHaveBeenCalledTimes(1)
  })

  it('returns 403 when scope is missing', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(false)
    const res = await PATCH(makeRequest({ key: 'min_order_amount', value: '100' }))
    expect(res.status).toBe(403)
    expect((await res.json()).error).toMatch(/insufficient/i)
  })

  it('returns 400 for non-editable key', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const res = await PATCH(makeRequest({ key: 'secret_key', value: 'hack' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/not editable/i)
  })

  it('rejects the messaging provider keys: the platform manages them', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    for (const key of ['feature_sms_provider', 'feature_whatsapp_provider']) {
      const res = await PATCH(makeRequest({ key, value: 'aws' }))
      expect(res.status).toBe(400)
      const batch = await PATCH(makeRequest({ updates: [{ key, value: 'aws' }] }))
      expect(batch.status).toBe(400)
    }
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('looks at the storefront texts and policies around a save, and a failure never fails it', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    vi.mocked(trackSettingTranslations).mockRejectedValueOnce(new Error('queue down'))
    expect((await PATCH(makeRequest({ key: 'meta_tagline', value: 'Fresh daily' }))).status).toBe(200)
    expect(trackSettingTranslations).toHaveBeenCalledWith(['meta_tagline'])
    await PATCH(makeRequest({ updates: [{ key: 'min_order_amount', value: 100 }, { key: 'business_hours', value: '9 to 6' }] }))
    expect(trackSettingTranslations).toHaveBeenLastCalledWith(['min_order_amount', 'business_hours'])
    await PATCH(makeRequest({ key: 'business_name', value: 'Jeffi Mart' }))
    expect(trackSettingTranslations).toHaveBeenLastCalledWith(['business_name'])
  })

  it('updates editable key and returns success', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)

    const res = await PATCH(makeRequest({ key: 'min_order_amount', value: 500 }))
    expect(res.status).toBe(200)
    expect((await res.json()).success).toBe(true)
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO site_settings'), [
      'min_order_amount',
      '500',
    ])
  })

  it('invalidates delivery cache for delivery_ keys', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)

    await PATCH(makeRequest({ key: 'delivery_charges_enabled', value: 'true' }))
    expect(mockInvalidate).toHaveBeenCalledOnce()
  })

  it('does not invalidate delivery cache for non-delivery keys', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)

    await PATCH(makeRequest({ key: 'min_order_amount', value: '100' }))
    expect(mockInvalidate).not.toHaveBeenCalled()
  })

  it('invalidates cache for all delivery_ prefixed keys', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)

    const deliveryKeys = [
      'delivery_charges_enabled',
      'delivery_free_threshold',
      'delivery_rate_per_kg',
      'delivery_free_weight_ceiling_kg',
    ]

    for (const key of deliveryKeys) {
      vi.clearAllMocks()
      mockAuth.mockResolvedValue(admin)
      mockHasScope.mockReturnValue(true)
      mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
      await PATCH(makeRequest({ key, value: 'test' }))
      expect(mockInvalidate).toHaveBeenCalledOnce()
    }
  })

  it('returns 500 on database error', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQuery.mockRejectedValue(new Error('DB error'))

    const res = await PATCH(makeRequest({ key: 'min_order_amount', value: '100' }))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toMatch(/failed to update/i)
  })

  describe('customer program switches', () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue(admin as any)
      mockHasScope.mockReturnValue(true)
      mockQuery.mockResolvedValue(undefined as any)
    })

    it('refuses to switch Refer & Earn on while loyalty is off, in single and batch mode', async () => {
      vi.mocked(getLoyaltySettings).mockResolvedValue({ enabled: false } as any)
      const single = await PATCH(makeRequest({ key: 'referral_enabled', value: 'true' }))
      expect(single.status).toBe(400)
      expect((await single.json()).error).toMatch(/loyalty program first/)
      const batch = await PATCH(makeRequest({ updates: [{ key: 'referral_enabled', value: 'true' }] }))
      expect(batch.status).toBe(400)
      expect(mockQuery).not.toHaveBeenCalled()
    })

    it('lets Refer & Earn be switched on with loyalty on, and off at any time', async () => {
      vi.mocked(getLoyaltySettings).mockResolvedValue({ enabled: true } as any)
      expect((await PATCH(makeRequest({ key: 'referral_enabled', value: 'true' }))).status).toBe(200)
      vi.mocked(getLoyaltySettings).mockResolvedValue({ enabled: false } as any)
      expect((await PATCH(makeRequest({ key: 'referral_enabled', value: 'false' }))).status).toBe(200)
      expect(mockQuery).toHaveBeenCalledTimes(2)
    })

    it('counts past orders silently the first time Loyalty is switched on', async () => {
      vi.mocked(getLoyaltySettings).mockResolvedValue({ enabled: true, launchedAt: null } as any)
      vi.mocked(reconcileLoyaltyUntilDone).mockResolvedValue({ users: 40, earned: 9645 } as any)
      const res = await PATCH(makeRequest({ key: 'loyalty_enabled', value: true }))
      expect(res.status).toBe(200)
      expect(mockQuery.mock.calls[0][1]).toEqual(['loyalty_enabled', 'true'])
      expect(mockQuery.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(reconcileLoyaltyUntilDone).mock.invocationCallOrder[0]
      )
      expect((await res.json()).firstPass).toMatchObject({ users: 40, earned: 9645 })
      // ...and only then switches on the tier-upgrade email.
      const enable = mockQuery.mock.calls.findIndex(c => String(c[0]).includes("kind = 'loyalty_tier_upgrade'"))
      expect(enable).toBeGreaterThan(0)
      expect(mockQuery.mock.invocationCallOrder[enable]).toBeGreaterThan(
        vi.mocked(reconcileLoyaltyUntilDone).mock.invocationCallOrder[0]
      )
    })

    it('does not rerun the first pass once launched, nor when Loyalty is switched off', async () => {
      vi.mocked(getLoyaltySettings).mockResolvedValue({ enabled: true, launchedAt: '2026-10-01' } as any)
      expect((await (await PATCH(makeRequest({ key: 'loyalty_enabled', value: 'true' }))).json()).firstPass).toBeNull()
      await PATCH(makeRequest({ updates: [{ key: 'loyalty_enabled', value: 'false' }] }))
      expect(reconcileLoyaltyUntilDone).not.toHaveBeenCalled()
      // An admin who switched the tier email off keeps it off when loyalty is toggled again.
      expect(mockQuery.mock.calls.some(c => String(c[0]).includes('loyalty_tier_upgrade'))).toBe(false)
    })

    it('saves the Birthday rewards switch without needing loyalty', async () => {
      vi.mocked(getLoyaltySettings).mockResolvedValue({ enabled: false } as any)
      expect((await PATCH(makeRequest({ key: 'feature_birthday_enabled', value: 'false' }))).status).toBe(200)
      expect(mockQuery.mock.calls[0][1]).toEqual(['feature_birthday_enabled', 'false'])
    })
  })

  describe('India-only switches', () => {
    const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const KEYS = [
      'feature_razorpay_enabled', 'feature_upi_enabled', 'feature_cod_enabled', 'feature_bank_transfer_enabled',
      'feature_razorpay_bank_transfer_enabled', 'feature_gst_enabled', 'feature_auto_awb_enabled',
      'feature_sms_enabled', 'feature_whatsapp_enabled', 'feature_agent_whatsapp_enabled',
    ]
    beforeEach(() => {
      region.current = null
      mockAuth.mockResolvedValue(admin as any)
      mockHasScope.mockReturnValue(true)
      mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    })
    afterEach(() => {
      region.current = null
    })

    it('refuses to switch any of them on outside India, alone or in a batch, and saves nothing', async () => {
      region.current = GERMANY
      for (const key of KEYS) {
        const res = await PATCH(makeRequest({ key, value: 'true' }))
        expect(res.status).toBe(409)
        expect(await res.json()).toMatchObject({ code: 'india_only', key })
      }
      const batch = await PATCH(makeRequest({ updates: [{ key: 'min_order_amount', value: 100 }, { key: 'feature_whatsapp_enabled', value: true }] }))
      expect(batch.status).toBe(409)
      expect((await batch.json()).error).toMatch(/Indian numbers only/)
      expect(mockQuery).not.toHaveBeenCalled()
    })

    it('says why: payments and GST, or platform messaging', async () => {
      region.current = GERMANY
      expect((await (await PATCH(makeRequest({ key: 'feature_cod_enabled', value: 'true' }))).json()).error).toMatch(/for stores in India/)
      expect((await (await PATCH(makeRequest({ key: 'feature_sms_enabled', value: 'true' }))).json()).error).toMatch(/Indian numbers only/)
    })

    it('lets a store outside India switch SMS on once it has a number of its own', async () => {
      region.current = GERMANY
      numbers.reach = { sms: ['DE'], whatsapp: [] }
      try {
        expect((await PATCH(makeRequest({ key: 'feature_sms_enabled', value: 'true' }))).status).not.toBe(409)
        const both = await PATCH(makeRequest({ updates: [{ key: 'feature_sms_enabled', value: true }, { key: 'feature_whatsapp_enabled', value: true }] }))
        expect(await both.json()).toMatchObject({ code: 'india_only', key: 'feature_whatsapp_enabled' })
      } finally {
        numbers.reach = { sms: [], whatsapp: [] }
      }
    })

    it('lets a store outside India switch them off', async () => {
      region.current = GERMANY
      const res = await PATCH(makeRequest({ updates: [{ key: 'feature_cod_enabled', value: 'false' }, { key: 'feature_gst_enabled', value: false }] }))
      expect(res.status).toBe(200)
      expect(mockQuery.mock.calls.map(c => c[1])).toEqual([['feature_cod_enabled', 'false'], ['feature_gst_enabled', 'false']])
    })

    it('shows a WhatsApp number of the store’s country when the typed one is no number', async () => {
      const refusal = async () => (await (await PATCH(makeRequest({ key: 'business_whatsapp', value: '12' }))).json()).error
      region.current = GERMANY
      expect(await refusal()).toContain('+49 1512 3456789')
      region.current = null
      expect(await refusal()).toContain('+91 98765 43210')
    })

    it('saves what a European legal notice prints', async () => {
      region.current = GERMANY
      const typed = [['business_vat_id', 'DE123456789'], ['business_representative', 'Lena Beispiel'], ['business_register', 'Amtsgericht München'], ['business_reg_number', 'HRB 12345']]
      const res = await PATCH(makeRequest({ updates: typed.map(([key, value]) => ({ key, value })) }))
      expect(res.status).toBe(200)
      expect(mockQuery.mock.calls.map(c => c[1])).toEqual(typed)
    })

    it('keeps an IBAN and a BIC in capitals, and an Indian account as it was typed', async () => {
      const saved = async (account: string, code: string) => {
        mockQuery.mockClear()
        expect((await PATCH(makeRequest({ updates: [{ key: 'bank_account', value: account }, { key: 'bank_ifsc', value: code }] }))).status).toBe(200)
        return mockQuery.mock.calls.map(c => (c[1] as string[])[1]).filter(Boolean)
      }
      region.current = GERMANY
      expect(await saved('de89 3704 0044 0532 0130 00', 'cobadeffxxx')).toEqual(['DE89 3704 0044 0532 0130 00', 'COBADEFFXXX'])
      region.current = null
      expect(await saved('5010 0234 567', 'sbin0001234')).toEqual(['5010 0234 567', 'sbin0001234'])
    })

    it('saves them in India as before, and reads the region only when one is switched on', async () => {
      expect((await PATCH(makeRequest({ key: 'min_order_amount', value: 100 }))).status).toBe(200)
      expect(getStoreRegion).not.toHaveBeenCalled()
      expect((await PATCH(makeRequest({ key: 'feature_cod_enabled', value: 'true' }))).status).toBe(200)
      expect(getStoreRegion).toHaveBeenCalledOnce()
      expect(mockQuery.mock.calls[1][1]).toEqual(['feature_cod_enabled', 'true'])
    })
  })
})
