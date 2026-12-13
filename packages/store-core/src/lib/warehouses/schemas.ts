import { z } from 'zod'
import { zIndianPin } from '@/lib/shared/validate'

// Request shapes shared by the warehouse routes and libs. No database here.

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

export const routingSettingsSchema = z.object({
  autoAssign: z.boolean(),
  strategy: z.enum(['majority', 'default']),
  tieBreakers: z.array(z.enum(['stock', 'pincode', 'default'])).max(3),
  fallbackToDefault: z.boolean(),
  allowSplit: z.boolean(),
  reassignOnHold: z.boolean().optional(),
})
