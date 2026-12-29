import { z } from 'zod'
import { TIME_ZONE, startOfZonedDay, zonedParts, zonedToday } from '@jeffi/i18n'

// Fast delivery from one warehouse, stored as JSON in site_settings.same_day_delivery. Delhivery's API books
// next-day (NDD) at best; same-day is for stores whose Delhivery contract covers it. Pure: safe to import from clients.

export const SAME_DAY_SETTINGS_KEY = 'same_day_delivery'

export type FastSpeed = 'same_day' | 'next_day'

export interface SameDaySettings {
  enabled: boolean
  /** What the store promises. next_day needs Delhivery's NDD on the account; same_day a same-day contract. */
  speed: FastSpeed
  /** Ships from this warehouse; null is the store's default warehouse. */
  warehouseId: string | null
  /** Last order time for today, IST, HH:MM. */
  cutoff: string
  /** Time promised to the customer, IST, HH:MM. */
  deliverBy: string
  /** Rupees added to Delhivery's Express rate. */
  markupFlat: number
  /** Percent of Delhivery's Express rate added on top. */
  markupPercent: number
  allowCod: boolean
  maxWeightKg: number
  /** Pincodes the store serves fast. Empty: next-day asks Delhivery per lane; same-day takes the warehouse's city. */
  pincodes: string[]
}

export const SAME_DAY_DEFAULTS: SameDaySettings = {
  enabled: false,
  speed: 'next_day',
  warehouseId: null,
  cutoff: '12:00',
  deliverBy: '21:00',
  markupFlat: 0,
  markupPercent: 0,
  allowCod: true,
  maxWeightKg: 10,
  pincodes: [],
}

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time such as 13:30')

export const sameDaySettingsSchema = z
  .object({
    enabled: z.boolean(),
    speed: z.enum(['same_day', 'next_day']).default('next_day'),
    warehouseId: z.string().uuid().nullable(),
    cutoff: hhmm,
    deliverBy: hhmm,
    markupFlat: z.number().min(0).max(10000),
    markupPercent: z.number().min(0).max(500),
    allowCod: z.boolean(),
    maxWeightKg: z.number().min(0.1).max(100),
    pincodes: z
      .array(z.string().trim().regex(/^\d{6}$/, 'Pincodes are six digits'))
      .max(2000)
      .transform(a => [...new Set(a)]),
  })
  .strict()
  .refine(s => s.deliverBy > s.cutoff, { message: 'The delivery time must be after the cut-off', path: ['deliverBy'] })

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def
}
const time = (v: unknown, def: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : def)

/** Lenient parse of the stored JSON; anything missing or bad falls back to its default. */
export function parseSameDaySettings(raw: unknown): SameDaySettings {
  let o: any = raw
  if (typeof raw === 'string') {
    try {
      o = raw ? JSON.parse(raw) : {}
    } catch {
      o = {}
    }
  }
  if (!o || typeof o !== 'object') o = {}
  const d = SAME_DAY_DEFAULTS
  return {
    enabled: o.enabled === true,
    speed: o.speed === 'same_day' ? 'same_day' : 'next_day',
    warehouseId: typeof o.warehouseId === 'string' && o.warehouseId ? o.warehouseId : null,
    cutoff: time(o.cutoff, d.cutoff),
    deliverBy: time(o.deliverBy, d.deliverBy),
    markupFlat: num(o.markupFlat, d.markupFlat, 0, 10000),
    markupPercent: num(o.markupPercent, d.markupPercent, 0, 500),
    allowCod: o.allowCod !== false,
    maxWeightKg: num(o.maxWeightKg, d.maxWeightKg, 0.1, 100),
    pincodes: Array.isArray(o.pincodes) ? [...new Set(o.pincodes.map((p: unknown) => String(p).trim()).filter((p: string) => /^\d{6}$/.test(p)))] as string[] : [],
  }
}

/** Express rate plus the store's markup, rounded up to the rupee. */
export function sameDayPrice(expressRate: number, s: Pick<SameDaySettings, 'markupFlat' | 'markupPercent'>): number {
  const base = Math.max(0, expressRate)
  return Math.ceil(base + (base * s.markupPercent) / 100 + s.markupFlat)
}

// Fast delivery books Delhivery, so it runs on India's clock (TIME_ZONE) for now.

/** Wall-clock parts of `at` in India. */
export function istParts(at: Date): { date: string; minutes: number; weekday: number } {
  const p = zonedParts(TIME_ZONE, at)
  return { date: zonedToday(TIME_ZONE, at), minutes: p.hour * 60 + p.minute, weekday: p.weekday }
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** The instant `hhmm` India time falls on India's calendar day `date` (YYYY-MM-DD); an impossible date gives an
 *  invalid instant. */
export function istInstant(date: string, hhmm: string): Date {
  try {
    return new Date(startOfZonedDay(TIME_ZONE, date).getTime() + toMinutes(hhmm) * 60_000)
  } catch {
    return new Date(NaN)
  }
}

export type SameDayWindow =
  | { open: true; date: string; cutoffAt: Date; promiseAt: Date }
  | { open: false; reason: 'after_cutoff' | 'closed_today' }

/** Whether an order placed at `now` can still go out today; promiseAt is today's delivery time (same-day).
 *  Working days: 0 Sunday … 6 Saturday. */
export function sameDayWindow(now: Date, s: Pick<SameDaySettings, 'cutoff' | 'deliverBy'>, workingDays: number[] | null): SameDayWindow {
  const { date, minutes, weekday } = istParts(now)
  const days = workingDays?.length ? workingDays : [1, 2, 3, 4, 5, 6]
  if (!days.includes(weekday)) return { open: false, reason: 'closed_today' }
  if (minutes >= toMinutes(s.cutoff)) return { open: false, reason: 'after_cutoff' }
  return { open: true, date, cutoffAt: istInstant(date, s.cutoff), promiseAt: istInstant(date, s.deliverBy) }
}

/** The IST calendar day after `date`, skipping Sundays (Delhivery does not deliver on them). */
export function nextDeliveryDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  do d.setUTCDate(d.getUTCDate() + 1)
  while (d.getUTCDay() === 0)
  return d.toISOString().slice(0, 10)
}
