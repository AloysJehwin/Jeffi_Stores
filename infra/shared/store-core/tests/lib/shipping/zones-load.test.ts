import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const queryMany = vi.hoisted(() => vi.fn())
const tenantCacheKey = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/db', () => ({ queryMany }))
vi.mock('@/lib/catalog/site-controls', () => ({ tenantCacheKey }))

import { deliveryIsExtra } from '@/lib/shipping/zones-load'

const row = (over: object = {}) => ({ id: 'z', name: 'Home', countries: ['DE'], postcodes: [], sort_order: 0, base_rate: '4.90', weight_bands: [], free_shipping_threshold: null, transit_days_min: null, transit_days_max: null, is_active: true, ...over })
const germany = { country: 'DE' }
let store = 0

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T10:00:00Z') })
  queryMany.mockReset()
  // Each test is another store, so none reads what an earlier one kept.
  tenantCacheKey.mockReset().mockResolvedValue(`store-${++store}`)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('deliveryIsExtra', () => {
  it('is true in a European store whose delivery can cost something, false where it is always free', async () => {
    queryMany.mockResolvedValue([row()])
    expect(await deliveryIsExtra(germany)).toBe(true)
    tenantCacheKey.mockResolvedValue(`store-${++store}`)
    queryMany.mockResolvedValue([row({ base_rate: '0' })])
    expect(await deliveryIsExtra({ country: 'GB' })).toBe(false)
  })

  it('asks nothing outside Europe', async () => {
    queryMany.mockResolvedValue([row()])
    for (const country of ['IN', 'US', 'AE', 'AU']) expect(await deliveryIsExtra({ country })).toBe(false)
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('keeps the answer for 30 seconds, for this store only', async () => {
    queryMany.mockResolvedValue([row()])
    await deliveryIsExtra(germany)
    queryMany.mockResolvedValue([])
    vi.setSystemTime(new Date('2026-12-26T10:00:29Z'))
    expect(await deliveryIsExtra(germany)).toBe(true)
    expect(queryMany).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date('2026-12-26T10:00:31Z'))
    expect(await deliveryIsExtra(germany)).toBe(false)
    tenantCacheKey.mockResolvedValue(`store-${++store}`)
    queryMany.mockResolvedValue([row()])
    expect(await deliveryIsExtra(germany)).toBe(true)
  })

  it('takes no page down when the zones cannot be read: the last answer, else none', async () => {
    queryMany.mockRejectedValue(new Error('db'))
    expect(await deliveryIsExtra(germany)).toBe(false)
    queryMany.mockResolvedValue([row()])
    expect(await deliveryIsExtra(germany)).toBe(true)
    queryMany.mockRejectedValue(new Error('db'))
    vi.setSystemTime(new Date('2026-12-26T10:05:00Z'))
    expect(await deliveryIsExtra(germany)).toBe(true)
  })
})
