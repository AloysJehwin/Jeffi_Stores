import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(() => true) }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))
vi.mock('@/lib/shipping/delivery-settings', () => ({ invalidateDeliverySettingsCache: vi.fn() }))
vi.mock('@/lib/loyalty/settings', () => ({ getLoyaltySettings: vi.fn() }))
vi.mock('@/lib/loyalty/reconcile', () => ({ reconcileLoyaltyUntilDone: vi.fn() }))
vi.mock('@/lib/i18n/content/site-content', () => ({ trackSettingTranslations: vi.fn(async () => async () => {}) }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { defaultsForCountry } = await import('@/lib/region/store-region')
  return { getStoreRegion: vi.fn(async () => ({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })) }
})
vi.mock('@/lib/payments/stripe/account', () => ({ onlinePaymentAbroad: vi.fn() }))

import { PATCH } from '@admin/app/api/(admin)/admin/settings/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { query } from '@/lib/shared/db'
import { onlinePaymentAbroad } from '@/lib/payments/stripe/account'

const req = (body: object) =>
  new NextRequest('http://localhost/api/admin/settings', { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

describe('digital products in a store outside India', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', username: 'admin', role: 'super_admin', scopes: ['settings'] } as any)
    vi.mocked(query).mockResolvedValue({ rows: [], rowCount: 1 } as any)
  })

  it('may be switched on once the store takes cards through its own Stripe account', async () => {
    vi.mocked(onlinePaymentAbroad).mockResolvedValue(true)
    const res = await PATCH(req({ key: 'feature_digital_products_enabled', value: 'true' }))
    expect(res.status).toBe(200)
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['feature_digital_products_enabled', 'true'])
  })

  it('stays refused without it, and Stripe never unlocks the other India-only switches', async () => {
    vi.mocked(onlinePaymentAbroad).mockResolvedValue(false)
    const off = await PATCH(req({ key: 'feature_digital_products_enabled', value: 'true' }))
    expect(off.status).toBe(409)
    vi.mocked(onlinePaymentAbroad).mockResolvedValue(true)
    const batch = await PATCH(req({ updates: [{ key: 'feature_digital_products_enabled', value: true }, { key: 'feature_cod_enabled', value: true }] }))
    expect(batch.status).toBe(409)
    expect(await batch.json()).toMatchObject({ code: 'india_only', key: 'feature_cod_enabled' })
    expect(query).not.toHaveBeenCalled()
  })
})
