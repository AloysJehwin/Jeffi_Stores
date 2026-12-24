import { describe, it, expect } from 'vitest'
import { hasOffset, offsetAtWallTime, scheduledAtIn } from '@admin/app/api/(admin)/admin/mailer/schedule-time'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

describe('mailer schedule time', () => {
  it('stores an Indian store\'s typed time exactly as before', () => {
    expect(scheduledAtIn('2026-12-28T10:00', INDIA_REGION)).toBe('2026-12-28T10:00:00+05:30')
    expect(scheduledAtIn('2027-07-01T23:45', { isIndia: true, timeZone: 'Europe/Berlin' })).toBe('2027-07-01T23:45:00+05:30')
  })

  it('reads a store abroad\'s typed time on its own clock, summer and winter', () => {
    expect(GERMANY.timeZone).toBe('Europe/Berlin')
    expect(scheduledAtIn('2026-12-28T10:00', GERMANY)).toBe('2026-12-28T10:00:00+01:00')
    expect(scheduledAtIn('2027-07-01T10:00', GERMANY)).toBe('2027-07-01T10:00:00+02:00')
    expect(new Date(scheduledAtIn('2026-12-28T10:00', GERMANY)).toISOString()).toBe('2026-12-28T09:00:00.000Z')
  })

  it('takes the offset of the moment itself on the day the clocks change', () => {
    // Berlin moves from +01:00 to +02:00 at 02:00 on 28 March 2027.
    expect(offsetAtWallTime('2027-03-28T01:30', 'Europe/Berlin')).toBe('+01:00')
    expect(offsetAtWallTime('2027-03-28T10:00', 'Europe/Berlin')).toBe('+02:00')
    // New York moves from -05:00 to -04:00 at 02:00 on 14 March 2027.
    expect(offsetAtWallTime('2027-03-14T00:30', 'America/New_York')).toBe('-05:00')
    expect(offsetAtWallTime('2027-03-14T09:00', 'America/New_York')).toBe('-04:00')
  })

  it('writes offsets west of UTC and in quarter hours', () => {
    expect(offsetAtWallTime('2027-01-10T09:00', 'America/New_York')).toBe('-05:00')
    expect(offsetAtWallTime('2027-01-10T09:00', 'Asia/Kathmandu')).toBe('+05:45')
    expect(offsetAtWallTime('2027-01-10T09:00', 'UTC')).toBe('+00:00')
  })

  it('keeps a value that names its own offset', () => {
    expect(hasOffset('2026-12-28T10:00:00Z')).toBe(true)
    expect(hasOffset('2026-12-28T10:00:00+01:00')).toBe(true)
    expect(hasOffset('2026-12-28T10:00')).toBe(false)
  })
})
