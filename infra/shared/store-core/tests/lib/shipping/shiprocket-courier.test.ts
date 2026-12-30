import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveShiprocketAuth: vi.fn() }))

import { parseCourierRule, pickCourier } from '@/lib/shipping/providers/shiprocket'
import { aggregatePackages } from '@/lib/shipping/providers/packages'

const list: any[] = [
  { courier_company_id: 1, rate: 90, estimated_delivery_days: 4, rating: 4.1 },
  { courier_company_id: 2, rate: 70, estimated_delivery_days: 5, rating: 3.9 },
  { courier_company_id: 3, rate: 120, estimated_delivery_days: 2, rating: 4.5 },
]

describe('parseCourierRule', () => {
  it('accepts the known rules and defaults the rest', () => {
    expect(parseCourierRule('cheapest')).toBe('cheapest')
    expect(parseCourierRule('pinned:12')).toBe('pinned:12')
    expect(parseCourierRule('pinned:abc')).toBe('recommended')
    expect(parseCourierRule(undefined)).toBe('recommended')
  })
})

describe('pickCourier', () => {
  it('applies each rule', () => {
    expect(pickCourier(list, 'cheapest')?.courier_company_id).toBe(2)
    expect(pickCourier(list, 'fastest')?.courier_company_id).toBe(3)
    expect(pickCourier(list, 'recommended', 1)?.courier_company_id).toBe(1)
    expect(pickCourier(list, 'recommended')?.courier_company_id).toBe(3)
    expect(pickCourier(list, 'pinned:2')?.courier_company_id).toBe(2)
  })

  it('falls back when the pinned courier is not offered, and returns null on an empty list', () => {
    expect(pickCourier(list, 'pinned:99', 1)?.courier_company_id).toBe(1)
    expect(pickCourier([], 'cheapest')).toBeNull()
  })
})

describe('aggregatePackages', () => {
  it('sums weight and height, takes the widest footprint', () => {
    const r = aggregatePackages([
      { weightGrams: 1000, lengthCm: 10, breadthCm: 5, heightCm: 3 },
      { weightGrams: 2000, lengthCm: 8, breadthCm: 9, heightCm: 4 },
    ])
    expect(r).toMatchObject({ weightKg: 3, lengthCm: 10, breadthCm: 9, heightCm: 7, count: 2 })
  })
})
