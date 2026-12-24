import { describe, it, expect } from 'vitest'
import { fromZonedWall, isWallTime, storeClockTime, zonedWall } from '@admin/app/(admin)/admin/coupons/_lib/store-clock'

const BERLIN = 'Europe/Berlin'
const INDIA = { isIndia: true, timeZone: 'Asia/Kolkata' }
const GERMANY = { isIndia: false, timeZone: BERLIN }

describe('coupon store clock', () => {
  it('reads a typed time on the zone clock, winter and summer', () => {
    expect(fromZonedWall(BERLIN, '2026-12-31T23:45')).toBe('2026-12-31T22:45:00.000Z')
    expect(fromZonedWall(BERLIN, '2026-07-01T10:00')).toBe('2026-07-01T08:00:00.000Z')
    expect(fromZonedWall('Asia/Kolkata', '2026-12-31T23:45')).toBe('2026-12-31T18:15:00.000Z')
  })

  it('reads times on the days the clocks change', () => {
    expect(fromZonedWall(BERLIN, '2026-03-29T01:30')).toBe('2026-03-29T00:30:00.000Z')
    expect(fromZonedWall(BERLIN, '2026-03-29T03:30')).toBe('2026-03-29T01:30:00.000Z')
    expect(fromZonedWall(BERLIN, '2026-10-25T03:30')).toBe('2026-10-25T02:30:00.000Z')
  })

  it('passes a moment that names its zone through', () => {
    expect(fromZonedWall(BERLIN, '2026-12-31T22:45:00.000Z')).toBe('2026-12-31T22:45:00.000Z')
  })

  it('shows a moment on the zone clock', () => {
    expect(zonedWall(BERLIN, '2026-12-31T22:45:00.000Z')).toBe('2026-12-31T23:45')
    expect(zonedWall(BERLIN, new Date('2026-07-01T08:00:00Z'))).toBe('2026-07-01T10:00')
  })

  it('keeps an Indian store as typed and reads a German one on its clock', () => {
    expect(storeClockTime('2026-12-31T23:45', INDIA)).toBe('2026-12-31T23:45')
    expect(storeClockTime('2026-12-31T23:45', GERMANY)).toBe('2026-12-31T22:45:00.000Z')
    expect(storeClockTime(null, GERMANY)).toBeNull()
    expect(isWallTime('2026-12-31T23:45')).toBe(true)
    expect(isWallTime('2026-12-31')).toBe(false)
  })
})
