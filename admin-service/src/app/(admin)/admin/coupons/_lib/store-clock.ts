// Typed date-times ('YYYY-MM-DDTHH:MM', as DateTimePicker posts them) on the store's clock. India keeps what it did.
import { zonedParts } from '@jeffi/i18n'
import type { StoreRegion } from '@/lib/region/store-region'

const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
const pad = (n: number, width = 2) => String(n).padStart(width, '0')

export const isWallTime = (value: unknown): value is string => typeof value === 'string' && WALL.test(value)

/** The zone's clock at `at`, as the picker holds it. */
export function zonedWall(timeZone: string, at: Date | string): string {
  const p = zonedParts(timeZone, new Date(at))
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`
}

// How far the zone's clock is ahead of UTC at `ms`, in ms.
function ahead(timeZone: string, ms: number): number {
  const p = zonedParts(timeZone, new Date(ms))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60000) * 60000
}

/** The moment a typed time names on the zone's clock, as ISO. A value that is not a typed time passes through. */
export function fromZonedWall(timeZone: string, value: string): string {
  const m = WALL.exec(value)
  if (!m) return value
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  // The second pass settles a clock change between the first guess and the answer.
  return new Date(asUtc - ahead(timeZone, asUtc - ahead(timeZone, asUtc))).toISOString()
}

/** A posted time: unchanged in India, else the moment it names on the store's clock. */
export function storeClockTime<T>(value: T, region: Pick<StoreRegion, 'isIndia' | 'timeZone'>): T | string {
  return !region.isIndia && isWallTime(value) ? fromZonedWall(region.timeZone, value) : value
}
