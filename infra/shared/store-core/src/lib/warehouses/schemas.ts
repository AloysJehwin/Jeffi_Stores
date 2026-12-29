import { z } from 'zod'
import { zIndianPin, zPhoneFor, zPostal } from '@/lib/shared/validate'
import { isIndiaStore } from '@/lib/region/country-policy'

// Request shapes shared by the warehouse routes and libs. No database here.

/** A short upper-case code from the name (initials, else the first letters). */
export function deriveCode(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
  const base = words.length > 1 ? words.map(w => w[0]).join('') : (words[0] ?? 'WH').slice(0, 4)
  return base.slice(0, 6) || 'WH'
}

const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Use HH:MM').nullish().or(z.literal(''))
const text = z.string().trim().max(300).nullish()

export const warehouseSchema = z.object({
  name: z.string().trim().min(1, 'Must not be empty').max(120),
  code: z.string().trim().max(20).nullish(),
  address: text,
  address_line2: text,
  contact_name: text,
  phone: z.string().regex(/^\d{10}$/, 'Must be 10 digits').nullish().or(z.literal('')),
  email: z.string().email().nullish().or(z.literal('')),
  city: text,
  state: text,
  pincode: zIndianPin.nullish().or(z.literal('')),
  country: text,
  gstin: z.string().trim().max(20).nullish(),
  is_default: z.boolean().optional(),
  opens_at: time,
  closes_at: time,
  cutoff_time: time,
  working_days: z.array(z.number().int().min(0).max(6)).max(7).nullish(),
})
export const warehousePatchSchema = warehouseSchema.partial()
export type WarehouseInput = z.infer<typeof warehouseSchema>

// Outside India: the country's postcode, and a phone kept in E.164 (the 10-digit rule is India's).
const abroadSchema = (country: string) =>
  warehouseSchema.extend({
    phone: zPhoneFor(country).nullish().or(z.literal('')),
    pincode: zPostal(country).nullish().or(z.literal('')),
  })

/** The shape for the store's country: India keeps warehouseSchema. */
export function warehouseSchemaFor(country: string) {
  return isIndiaStore({ country }) ? warehouseSchema : abroadSchema(country)
}

export function warehousePatchSchemaFor(country: string) {
  return isIndiaStore({ country }) ? warehousePatchSchema : abroadSchema(country).partial()
}

export const routingSettingsSchema = z.object({
  autoAssign: z.boolean(),
  strategy: z.enum(['majority', 'default']),
  tieBreakers: z.array(z.enum(['stock', 'pincode', 'default'])).max(3),
  fallbackToDefault: z.boolean(),
  allowSplit: z.boolean(),
  reassignOnHold: z.boolean().optional(),
})
