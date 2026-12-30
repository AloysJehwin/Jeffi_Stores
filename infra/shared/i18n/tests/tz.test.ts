import { describe, it, expect } from 'vitest'
import { addZonedDays, calendarDay, fromZonedWallTime, isValidTimeZone, startOfZonedDay, zonedHour, zonedParts, zonedToday, zonedWallTime } from '../src'

const HOUR = 3_600_000
const at = (iso: string) => new Date(iso)
const startIso = (tz: string, ymd: string) => startOfZonedDay(tz, ymd).toISOString()
const hoursIn = (tz: string, ymd: string) =>
  (startOfZonedDay(tz, addZonedDays(tz, ymd, 1)).getTime() - startOfZonedDay(tz, ymd).getTime()) / HOUR

describe('time zones', () => {
  it('accepts IANA zone names only', () => {
    for (const tz of ['Asia/Kolkata', 'America/New_York', 'Europe/Berlin', 'UTC', 'America/Argentina/Buenos_Aires', 'Etc/GMT+5']) {
      expect(isValidTimeZone(tz), tz).toBe(true)
    }
    for (const tz of ['Not/AZone', '', '+05:30', 'IST+5', 'Asia/Kolkata ', '../etc']) expect(isValidTimeZone(tz), tz).toBe(false)
  })

  it('reads the day and the hour in the zone around midnight', () => {
    expect(zonedToday('Asia/Kolkata', at('2026-03-04T18:29:59Z'))).toBe('2026-03-04')
    expect(zonedToday('Asia/Kolkata', at('2026-03-04T18:30:00Z'))).toBe('2026-03-05')
    expect(zonedHour('Asia/Kolkata', at('2026-03-04T18:30:00Z'))).toBe(0)
    expect(zonedToday('America/New_York', at('2026-03-05T04:59:59Z'))).toBe('2026-03-04')
    expect(zonedHour('America/New_York', at('2026-03-05T04:59:59Z'))).toBe(23)
    expect(zonedToday('America/New_York', at('2026-03-05T05:00:00Z'))).toBe('2026-03-05')
    expect(zonedToday('Pacific/Auckland', at('2026-12-31T10:59:59Z'))).toBe('2026-12-31')
    expect(zonedToday('Pacific/Auckland', at('2026-12-31T11:00:00Z'))).toBe('2027-01-01')
    expect(zonedToday('UTC', at('2026-03-04T23:59:59Z'))).toBe('2026-03-04')
  })

  it('reads the day of a DATE column whatever zone the server made it midnight in', () => {
    expect(calendarDay('2026-12-25')).toBe('2026-12-25')
    expect(calendarDay(at('2026-12-25T00:00:00Z'))).toBe('2026-12-25') // a server in UTC
    expect(calendarDay(at('2026-12-24T18:30:00Z'))).toBe('2026-12-25') // in India
    expect(calendarDay('2026-12-25T05:00:00.000Z')).toBe('2026-12-25') // in New York, sent as JSON
  })

  it('gives the parts of a moment, with Sunday as weekday 0', () => {
    expect(zonedParts('Asia/Kolkata', at('2026-03-04T20:45:00Z'))).toEqual({ year: 2026, month: 3, day: 5, hour: 2, minute: 15, weekday: 4 })
    expect(zonedParts('America/New_York', at('2026-03-04T20:45:00Z'))).toEqual({ year: 2026, month: 3, day: 4, hour: 15, minute: 45, weekday: 3 })
    expect(zonedParts('Europe/Berlin', at('2026-03-29T12:00:00Z')).weekday).toBe(0)
  })

  it('follows the daylight-saving switches in Berlin', () => {
    // 29 March 2026: 02:00 becomes 03:00. 25 October: 03:00 becomes 02:00.
    expect(zonedParts('Europe/Berlin', at('2026-03-29T00:59:59Z'))).toMatchObject({ day: 29, hour: 1, minute: 59 })
    expect(zonedParts('Europe/Berlin', at('2026-03-29T01:00:00Z'))).toMatchObject({ day: 29, hour: 3, minute: 0 })
    expect(zonedHour('Europe/Berlin', at('2026-10-25T00:30:00Z'))).toBe(2)
    expect(zonedHour('Europe/Berlin', at('2026-10-25T01:30:00Z'))).toBe(2)
    expect(startIso('Europe/Berlin', '2026-03-29')).toBe('2026-03-28T23:00:00.000Z')
    expect(startIso('Europe/Berlin', '2026-03-30')).toBe('2026-03-29T22:00:00.000Z')
    expect(startIso('Europe/Berlin', '2026-10-25')).toBe('2026-10-24T22:00:00.000Z')
    expect(startIso('Europe/Berlin', '2026-10-26')).toBe('2026-10-25T23:00:00.000Z')
    expect(hoursIn('Europe/Berlin', '2026-03-29')).toBe(23)
    expect(hoursIn('Europe/Berlin', '2026-10-25')).toBe(25)
    expect(hoursIn('Europe/Berlin', '2026-06-15')).toBe(24)
  })

  it('follows the daylight-saving switches in New York', () => {
    // 8 March 2026: 02:00 becomes 03:00. 1 November: 02:00 becomes 01:00.
    expect(zonedParts('America/New_York', at('2026-03-08T06:59:00Z'))).toMatchObject({ day: 8, hour: 1, minute: 59 })
    expect(zonedParts('America/New_York', at('2026-03-08T07:00:00Z'))).toMatchObject({ day: 8, hour: 3, minute: 0 })
    expect(zonedHour('America/New_York', at('2026-11-01T05:30:00Z'))).toBe(1)
    expect(zonedHour('America/New_York', at('2026-11-01T06:30:00Z'))).toBe(1)
    expect(startIso('America/New_York', '2026-03-08')).toBe('2026-03-08T05:00:00.000Z')
    expect(startIso('America/New_York', '2026-03-09')).toBe('2026-03-09T04:00:00.000Z')
    expect(startIso('America/New_York', '2026-11-01')).toBe('2026-11-01T04:00:00.000Z')
    expect(startIso('America/New_York', '2026-11-02')).toBe('2026-11-02T05:00:00.000Z')
    expect(hoursIn('America/New_York', '2026-03-08')).toBe(23)
    expect(hoursIn('America/New_York', '2026-11-01')).toBe(25)
  })

  it('has no switches in Kolkata', () => {
    for (const ymd of ['2026-03-08', '2026-03-29', '2026-10-25', '2026-11-01', '2026-12-31']) {
      expect(hoursIn('Asia/Kolkata', ymd)).toBe(24)
      expect(startOfZonedDay('Asia/Kolkata', ymd).getTime()).toBe(Date.parse(`${ymd}T00:00:00+05:30`))
    }
    expect(startIso('Asia/Kolkata', '2026-03-05')).toBe('2026-03-04T18:30:00.000Z')
  })

  it('starts a day at the clock change when midnight is skipped, and at the first midnight when it repeats', () => {
    // The Azores go from 00:00 to 01:00 on 29 March 2026, and from 01:00 back to 00:00 on 25 October.
    const skipped = startOfZonedDay('Atlantic/Azores', '2026-03-29')
    expect(skipped.toISOString()).toBe('2026-03-29T01:00:00.000Z')
    expect(zonedParts('Atlantic/Azores', skipped)).toMatchObject({ day: 29, hour: 1, minute: 0 })
    expect(zonedToday('Atlantic/Azores', new Date(skipped.getTime() - 1000))).toBe('2026-03-28')
    expect(startIso('Atlantic/Azores', '2026-10-25')).toBe('2026-10-25T00:00:00.000Z')
  })

  it('adds calendar days whatever their length', () => {
    expect(addZonedDays('Europe/Berlin', '2026-03-28', 1)).toBe('2026-03-29')
    expect(addZonedDays('Europe/Berlin', '2026-03-28', 2)).toBe('2026-03-30')
    expect(addZonedDays('America/New_York', '2026-11-01', 1)).toBe('2026-11-02')
    expect(addZonedDays('Asia/Kolkata', '2026-12-31', 1)).toBe('2027-01-01')
    expect(addZonedDays('Asia/Kolkata', '2028-02-28', 1)).toBe('2028-02-29')
    expect(addZonedDays('Asia/Kolkata', '2026-03-01', -1)).toBe('2026-02-28')
    expect(addZonedDays('UTC', '2026-01-31', 30)).toBe('2026-03-02')
  })

  it('refuses unknown zones and days that do not exist', () => {
    expect(() => zonedToday('Not/AZone')).toThrow(RangeError)
    expect(() => addZonedDays('Not/AZone', '2026-03-05', 1)).toThrow(RangeError)
    expect(() => startOfZonedDay('Asia/Kolkata', '2026-02-30')).toThrow(RangeError)
    expect(() => startOfZonedDay('Asia/Kolkata', '5 Mar 2026')).toThrow(RangeError)
  })
})

describe('typed times on a zone clock', () => {
  it('reads India and Germany at their own offsets, summer and winter', () => {
    expect(fromZonedWallTime('Asia/Kolkata', '2026-12-28T10:00').toISOString()).toBe('2026-12-28T04:30:00.000Z')
    expect(fromZonedWallTime('Europe/Berlin', '2026-12-28T10:00').toISOString()).toBe('2026-12-28T09:00:00.000Z')
    expect(fromZonedWallTime('Europe/Berlin', '2026-07-01T10:00').toISOString()).toBe('2026-07-01T08:00:00.000Z')
    expect(fromZonedWallTime('Asia/Kolkata', '2026-12-28T10:00:30').toISOString()).toBe('2026-12-28T04:30:30.000Z')
  })

  it('writes the clock back as the picker holds it', () => {
    expect(zonedWallTime('Asia/Kolkata', new Date('2026-12-28T04:30:00Z'))).toBe('2026-12-28T10:00')
    expect(zonedWallTime('Europe/Berlin', new Date('2026-07-01T08:00:59Z'))).toBe('2026-07-01T10:00')
    for (const tz of ['America/New_York', 'Asia/Tokyo', 'Australia/Sydney', 'Asia/Kolkata']) {
      expect(zonedWallTime(tz, fromZonedWallTime(tz, '2026-05-14T18:45'))).toBe('2026-05-14T18:45')
    }
  })

  it('gives a time a clock change skips or repeats one of the offsets around it', () => {
    expect(['2026-03-29T00:30:00.000Z', '2026-03-29T01:30:00.000Z']).toContain(fromZonedWallTime('Europe/Berlin', '2026-03-29T02:30').toISOString())
    expect(['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z']).toContain(fromZonedWallTime('Europe/Berlin', '2026-10-25T02:30').toISOString())
  })

  it('refuses what is not a typed time', () => {
    expect(() => fromZonedWallTime('Asia/Kolkata', '2026-12-28')).toThrow(RangeError)
    expect(() => fromZonedWallTime('Asia/Kolkata', '10:00')).toThrow(RangeError)
    expect(() => fromZonedWallTime('Not/AZone', '2026-12-28T10:00')).toThrow(RangeError)
  })
})
