import { describe, it, expect, vi, beforeEach } from 'vitest'

const { queryOne, query, invalidate } = vi.hoisted(() => ({ queryOne: vi.fn(), query: vi.fn(), invalidate: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ query, queryOne, queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ invalidateSiteControlsCache: invalidate }))
vi.mock('@/lib/warehouses/provider-sync', () => ({
  deactivateWarehouseAtProviders: vi.fn(),
  setDefaultAtProviders: vi.fn(),
  syncWarehouseToProviders: vi.fn(),
}))

import { syncDefaultToSiteSettings } from '@/lib/warehouses/warehouses'

const written = () => Object.fromEntries(query.mock.calls.map(c => [c[1][0], c[1][1]]))
const wh = { id: 'w1', name: 'Main', address: '12 MG Road', address_line2: 'Unit 2', phone: '9999999999', pincode: '560001', is_default: true, is_active: true }

describe('syncDefaultToSiteSettings', () => {
  beforeEach(() => {
    queryOne.mockReset()
    query.mockReset()
    invalidate.mockReset()
  })

  it('mirrors the default warehouse into the delhivery_* settings', async () => {
    queryOne.mockResolvedValueOnce(wh).mockResolvedValueOnce(null)
    await syncDefaultToSiteSettings('w1')
    expect(written()).toEqual({
      delhivery_pickup_location: 'Main',
      delhivery_seller_name: 'Main',
      delhivery_seller_address: '12 MG Road, Unit 2',
      delhivery_seller_phone: '9999999999',
      delhivery_origin_pincode: '560001',
    })
    expect(invalidate).toHaveBeenCalled()
  })

  it('uses the name registered at the provider', async () => {
    queryOne.mockResolvedValueOnce(wh).mockResolvedValueOnce({ remote_name: 'Main Hub' })
    await syncDefaultToSiteSettings('w1')
    expect(written().delhivery_pickup_location).toBe('Main Hub')
  })

  it('leaves the stored pincode alone when the warehouse has none valid', async () => {
    queryOne.mockResolvedValueOnce({ ...wh, pincode: '56' }).mockResolvedValueOnce(null)
    await syncDefaultToSiteSettings('w1')
    expect(written()).not.toHaveProperty('delhivery_origin_pincode')
  })

  it('does nothing for a warehouse that is not the active default', async () => {
    queryOne.mockResolvedValueOnce(null)
    await syncDefaultToSiteSettings('w2')
    expect(query).not.toHaveBeenCalled()
  })
})
