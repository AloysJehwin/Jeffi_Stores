import { z } from 'zod'
import { DATE_STYLES, FACTS, NUMBER_KINDS, RESTARTS, SEPARATORS } from './types'
import type { NumberFormat } from './types'

const Letters = z.record(z.string().max(20), z.string().max(3)).optional()

export const BlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), value: z.string().max(10) }),
  z.object({ type: z.literal('year'), digits: z.union([z.literal(2), z.literal(4)]) }),
  z.object({ type: z.literal('month'), style: z.enum(['number', 'name']) }),
  z.object({ type: z.literal('date'), style: z.enum(DATE_STYLES) }),
  z.object({ type: z.literal('day') }),
  z.object({ type: z.literal('week') }),
  z.object({ type: z.literal('fy'), style: z.enum(['short', 'dash']) }),
  z.object({ type: z.literal('time'), seconds: z.boolean() }),
  z.object({ type: z.literal('counter'), length: z.number().int(), start: z.number().int(), restart: z.enum(RESTARTS) }),
  z.object({ type: z.literal('fact'), fact: z.enum(FACTS), letters: Letters }),
])

export const NumberFormatSchema = z.object({
  blocks: z.array(BlockSchema).max(12),
  separator: z.enum(SEPARATORS),
  random: z.object({ length: z.union([z.literal(0), z.literal(4), z.literal(5), z.literal(6)]), chars: z.enum(['mixed', 'digits']) }),
}) satisfies z.ZodType<NumberFormat>

/** PUT /api/admin/settings/numbering: a kind's new format, or null for "back to how it was". */
export const SaveNumberFormat = z.object({ kind: z.enum(NUMBER_KINDS), format: NumberFormatSchema.nullable() })
export type SaveNumberFormat = z.infer<typeof SaveNumberFormat>
