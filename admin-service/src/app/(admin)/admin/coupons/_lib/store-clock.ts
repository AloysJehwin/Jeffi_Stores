// Typed date-times ('YYYY-MM-DDTHH:MM', as DateTimePicker posts them) on the store's clock. India keeps what it did.
import { fromZonedWallTime, zonedWallTime } from '@jeffi/i18n'
import type { StoreRegion } from '@/lib/region/store-region'

const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

export const isWallTime = (value: unknown): value is string => typeof value === 'string' && WALL.test(value)

/** The zone's clock at `at`, as the picker holds it. */
export function zonedWall(timeZone: string, at: Date | string): string {
  return zonedWallTime(timeZone, new Date(at))
}

/** The moment a typed time names on the zone's clock, as ISO. A value that is not a typed time passes through. */
export function fromZonedWall(timeZone: string, value: string): string {
  return isWallTime(value) ? fromZonedWallTime(timeZone, value).toISOString() : value
}

/** A posted time: unchanged in India, else the moment it names on the store's clock. */
export function storeClockTime<T>(value: T, region: Pick<StoreRegion, 'isIndia' | 'timeZone'>): T | string {
  return !region.isIndia && isWallTime(value) ? fromZonedWall(region.timeZone, value) : value
}
