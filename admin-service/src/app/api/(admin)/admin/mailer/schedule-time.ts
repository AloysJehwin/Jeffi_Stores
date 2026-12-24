import { zonedParts } from '@jeffi/i18n'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'

// The schedule picker sends the store's wall clock as typed ('2026-12-28T10:00'). It is stored with the store zone's
// offset at that moment, so a clock change that day counts. India's offset never changes, so its value is as before.
const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/

// How far the zone's clock is ahead of UTC at a whole-minute instant.
function aheadOfUtc(tz: string, ms: number): number {
  const p = zonedParts(tz, new Date(ms))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms
}

/** A value with its own offset or Z: stored as it is. */
export function hasOffset(raw: string): boolean {
  return raw.includes('+') || raw.endsWith('Z')
}

/** The zone's offset ('+01:00', '-05:00') when its clock shows `wall`; the current one when `wall` is no date and time.
 *  A time that a clock change skips or repeats gets one of the two offsets around the change. */
export function offsetAtWallTime(wall: string, tz: string): string {
  const m = WALL.exec(wall)
  const read = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : Math.floor(Date.now() / 60000) * 60000
  // The offset at the wall time read as UTC, then at the moment that gives: a change between the two is caught.
  const first = aheadOfUtc(tz, read)
  const minutes = Math.round((m ? aheadOfUtc(tz, read - first) : first) / 60000)
  const abs = Math.abs(minutes)
  return `${minutes < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
}

/** A typed time without an offset, as the moment it means in the store's zone. */
export function scheduledAtIn(raw: string, region: Pick<StoreRegion, 'isIndia' | 'timeZone'>): string {
  return `${raw}:00${offsetAtWallTime(raw, region.isIndia ? INDIA_REGION.timeZone : region.timeZone)}`
}
