import { describe, it, expect } from 'vitest'
import { resolveShiprocketStatus } from '@/lib/shipping/shipment-status'

describe('resolveShiprocketStatus', () => {
  it('maps status ids', () => {
    expect(resolveShiprocketStatus(6)).toBe('picked_up')
    expect(resolveShiprocketStatus(7)).toBe('delivered')
    expect(resolveShiprocketStatus(17)).toBe('out_for_delivery')
    expect(resolveShiprocketStatus('9')).toBe('rto_initiated')
    expect(resolveShiprocketStatus(10)).toBe('rto_delivered')
  })

  it('returns null for statuses that change nothing', () => {
    expect(resolveShiprocketStatus(8)).toBeNull()
    expect(resolveShiprocketStatus(null, '')).toBeNull()
  })

  it('falls back to the label when the id is unknown', () => {
    expect(resolveShiprocketStatus(999, 'Delivered')).toBe('delivered')
  })
})
