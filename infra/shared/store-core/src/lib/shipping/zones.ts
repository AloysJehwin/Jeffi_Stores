import { z } from 'zod'
import { COUNTRIES, countryInfo } from '@jeffi/i18n'
import { roundStoreMoney } from '@/lib/orders/store-money'

// Shipping zones of a store outside India (shipping_zones). The first active zone by sort order that takes a destination
// prices it; a destination no zone takes is not delivered to. India keeps its carrier quotes and never reads these.
// Pure, so the admin page checks zones by the same rules.

/** In a zone's countries: every country an earlier zone did not take. */
export const ANY_COUNTRY = '*'

export interface WeightBand {
  /** The heaviest parcel the band takes, in kg. */
  upToKg: number
  price: number
}

export interface ShippingZone {
  id: string
  name: string
  countries: string[]
  postcodes: string[]
  sortOrder: number
  /** The price when the zone has no weight bands. */
  baseRate: number
  weightBands: WeightBand[]
  /** Free at or above this subtotal. */
  freeThreshold: number | null
  transitDaysMin: number | null
  transitDaysMax: number | null
  isActive: boolean
}

/** Why no zone takes a destination: none lists its country, or none of those that do lists its postcode. */
export type ZoneMiss = 'country' | 'area'

/** Why a store outside India can't ship an order: no zone takes the address, or the parcel is heavier than its zone's
 *  heaviest band. */
export type ShippingRefusal = ZoneMiss | 'weight'

/** Thrown where a store outside India would otherwise quote a delivery it can't make; the order routes answer 422. */
export class ShippingRefused extends Error {
  constructor(readonly reason: ShippingRefusal) {
    super(`Shipping refused: ${reason}`)
    this.name = 'ShippingRefused'
  }
}

export type ZoneLookup = { zone: ShippingZone; miss: null } | { zone: null; miss: ZoneMiss }

const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : fallback
}
const optNum = (v: unknown): number | null => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const byWeight = (a: WeightBand, b: WeightBand) => a.upToKg - b.upToKg

/** A shipping_zones row; numeric columns arrive as text. */
export function zoneFromRow(row: Record<string, unknown>): ShippingZone {
  const list = (v: unknown) => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : [])
  const bands = (Array.isArray(row.weight_bands) ? row.weight_bands : [])
    .map((b: any) => ({ upToKg: num(b?.upToKg, NaN), price: num(b?.price, NaN) }))
    .filter(b => b.upToKg > 0 && b.price >= 0)
    .sort(byWeight)
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    countries: list(row.countries).map(c => c.toUpperCase()),
    postcodes: list(row.postcodes),
    sortOrder: num(row.sort_order, 0),
    baseRate: Math.max(0, num(row.base_rate, 0)),
    weightBands: bands,
    freeThreshold: optNum(row.free_shipping_threshold),
    transitDaysMin: optNum(row.transit_days_min),
    transitDaysMax: optNum(row.transit_days_max),
    isActive: row.is_active !== false,
  }
}

const compact = (s: string) => String(s ?? '').toUpperCase().replace(/[\s-]/g, '')
const RANGE = '...'
// Some keyboards turn '...' into one ellipsis character.
const normalized = (pattern: string) => String(pattern ?? '').trim().replace(/\u2026/g, RANGE)
// A postcode or a beginning: letters, digits, spaces and hyphens, and one * at the end at most.
const PREFIX = /^[A-Za-z0-9 -]*[A-Za-z0-9][A-Za-z0-9 -]*\*?$/
// '10115-10117' is a range typed with a dash and matches nothing; '12345-6789', '100-0001' and '00-001' are postcodes.
const DASHED_RANGE = /^(\d{4,}) *- *(\d+)$/

function rangeEnds(pattern: string): [string, string] | null {
  const ends = pattern.split(RANGE)
  if (ends.length !== 2) return null
  const lo = compact(ends[0])
  const hi = compact(ends[1])
  return /^\d+$/.test(lo) && /^\d+$/.test(hi) && lo.length === hi.length && lo <= hi ? [lo, hi] : null
}

/** A range is two numbers of the same length; anything else is a prefix. */
export function isPostcodePattern(input: string): boolean {
  const pattern = normalized(input)
  if (pattern.includes(RANGE)) return rangeEnds(pattern) !== null
  const dashed = DASHED_RANGE.exec(pattern)
  return PREFIX.test(pattern) && !(dashed && dashed[1].length === dashed[2].length)
}

/**
 * 'SW1A' and 'BT*' take postcodes that start with them; '10000...14999' takes the numbers between, read from the start at
 * the range's length, so a ZIP+4 counts by its first five digits. Case, spaces and hyphens don't count.
 */
export function postcodeInPattern(postcode: string, input: string): boolean {
  const pattern = normalized(input)
  const code = compact(postcode)
  if (!code) return false
  if (pattern.includes(RANGE)) {
    const ends = rangeEnds(pattern)
    if (!ends || !/^\d+$/.test(code) || code.length < ends[0].length) return false
    const head = code.slice(0, ends[0].length)
    return head >= ends[0] && head <= ends[1]
  }
  return code.startsWith(compact(pattern).replace(/\*+$/, ''))
}

/** The zone that takes a destination: the first active one by sort order that lists its country, or every other
 *  country, and, when it lists postcodes, one of them. */
export function zoneFor(zones: readonly ShippingZone[], country: string, postcode: string): ZoneLookup {
  const code = String(country ?? '').trim().toUpperCase()
  let listed = false
  const tried = zones.filter(z => z.isActive).sort((a, b) => a.sortOrder - b.sortOrder)
  for (const zone of tried) {
    if (!zone.countries.includes(code) && !zone.countries.includes(ANY_COUNTRY)) continue
    listed = true
    if (zone.postcodes.length && !zone.postcodes.some(p => postcodeInPattern(postcode, p))) continue
    return { zone, miss: null }
  }
  return { zone: null, miss: listed ? 'area' : 'country' }
}

export interface ZoneCharge {
  charge: number
  /** Free by the zone's threshold. */
  free: boolean
}

/** The zone's charge for a parcel, in the store's currency. Null when it weighs more than the zone's heaviest band:
 *  the zone can't take it, and its free threshold doesn't change that. */
export function zoneCharge(zone: ShippingZone, parcel: { weightGrams: number; subtotal: number; currency: string }): ZoneCharge | null {
  let price = zone.baseRate
  if (zone.weightBands.length) {
    const kg = Math.max(0, Number(parcel.weightGrams) || 0) / 1000
    const band = [...zone.weightBands].sort(byWeight).find(b => kg <= b.upToKg)
    if (!band) return null
    price = band.price
  }
  if (zone.freeThreshold != null && zone.freeThreshold > 0 && parcel.subtotal >= zone.freeThreshold) return { charge: 0, free: true }
  return { charge: roundStoreMoney(Math.max(0, price), parcel.currency), free: false }
}

/** Whether any delivery the store offers costs the buyer something, free above a subtotal or not. */
export const chargesForDelivery = (zones: readonly ShippingZone[]): boolean =>
  zones.some(z => z.isActive && (z.weightBands.length ? z.weightBands.some(b => b.price > 0) : z.baseRate > 0))

/** Whether a delivery crosses a customs border, so the buyer may owe import duties on arrival (DAP): another country,
 *  unless both are in the EU. */
export function crossesCustoms(storeCountry: string, destination: string): boolean {
  const from = String(storeCountry ?? '').trim().toUpperCase()
  const to = String(destination ?? '').trim().toUpperCase()
  if (!from || !to || from === to) return false
  return !(countryInfo(from)?.eu && countryInfo(to)?.eu)
}

// Column limits: base_rate numeric(10,2), free_shipping_threshold numeric(12,2).
const MAX_PRICE = 99_999_999.99
const MAX_THRESHOLD = 9_999_999_999.99

const zCountry = z
  .string()
  .trim()
  .toUpperCase()
  .refine(c => c === ANY_COUNTRY || Object.prototype.hasOwnProperty.call(COUNTRIES, c), 'invalidCountry')

// A blank price or weight arrives as null and is refused: only a typed 0 means free.
const zPrice = z.number({ error: 'invalidPrice' }).min(0, 'invalidPrice').max(MAX_PRICE, 'invalidPrice')

/** One zone as the admin page saves it. Messages are keys under admin.commerce.shippingZones.errors. */
export const zoneInputSchema = z
  .object({
    id: z.string().uuid().nullish(),
    name: z.string().trim().min(1, 'nameRequired').max(100, 'nameTooLong'),
    countries: z
      .array(zCountry)
      .min(1, 'countriesRequired')
      .max(300)
      .transform(list => [...new Set(list)]),
    postcodes: z.array(z.string().trim().max(40).refine(isPostcodePattern, 'invalidPostcode').transform(normalized)).max(500).default([]),
    // Read only when there are no bands.
    baseRate: zPrice.nullish(),
    weightBands: z
      .array(z.object({ upToKg: z.number({ error: 'invalidWeight' }).positive('invalidWeight').max(100_000, 'invalidWeight'), price: zPrice }))
      .max(50)
      .default([]),
    freeThreshold: z.number().positive('invalidThreshold').max(MAX_THRESHOLD, 'invalidThreshold').nullish(),
    transitDaysMin: z.number().int('invalidDays').min(0, 'invalidDays').max(365, 'invalidDays').nullish(),
    transitDaysMax: z.number().int('invalidDays').min(0, 'invalidDays').max(365, 'invalidDays').nullish(),
    isActive: z.boolean().default(true),
  })
  .superRefine((zone, ctx) => {
    if (!zone.weightBands.length && zone.baseRate == null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['baseRate'], message: 'invalidPrice' })
    if (zone.transitDaysMin != null && zone.transitDaysMax != null && zone.transitDaysMin > zone.transitDaysMax) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['transitDaysMax'], message: 'daysOrder' })
    }
    const kgs = zone.weightBands.map(b => b.upToKg)
    if (new Set(kgs).size !== kgs.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['weightBands'], message: 'bandsRepeat' })
  })

export const zonesInputSchema = z.object({
  zones: z.array(zoneInputSchema).max(100, 'tooMany'),
  // The ids the page loaded: a save deletes only those of them it dropped.
  loadedIds: z.array(z.string().uuid()).max(100).default([]),
})

export type ZoneInput = z.infer<typeof zoneInputSchema>
