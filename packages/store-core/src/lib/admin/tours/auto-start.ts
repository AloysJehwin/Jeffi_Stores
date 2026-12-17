import { ALL_TOURS, type AdminTour, type TourProgress } from './types'

export const NEW_STORE_DAYS = 60
export const NEW_ADMIN_DAYS = 30
const DAY = 86_400_000

const within = (at: Date | string | null | undefined, now: Date, days: number) => {
  if (!at) return false
  const t = new Date(at).getTime()
  return Number.isFinite(t) && now.getTime() - t < days * DAY
}

/**
 * Whether tours may start by themselves for this admin: the Site controls switch is on, and the store is new
 * (its earliest admin joined within NEW_STORE_DAYS) or the admin is (own created_at within NEW_ADMIN_DAYS).
 */
export function autoStartApplies(i: {
  enabled: boolean
  now: Date
  storeFirstAdminAt: Date | string | null | undefined
  adminCreatedAt: Date | string | null | undefined
}): boolean {
  if (!i.enabled) return false
  return within(i.storeFirstAdminAt, i.now, NEW_STORE_DAYS) || within(i.adminCreatedAt, i.now, NEW_ADMIN_DAYS)
}

/** Opens by itself: auto-start applies, no '*' dismissal, and this tour is not finished at its current version. */
export function shouldAutoStart(tour: Pick<AdminTour, 'id' | 'version'>, progress: TourProgress, autoStart: boolean): boolean {
  if (!autoStart || progress[ALL_TOURS]) return false
  const done = progress[tour.id]
  return !done || done.version < tour.version
}
