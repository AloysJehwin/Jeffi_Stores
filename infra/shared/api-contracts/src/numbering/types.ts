// How a store's new entries get their numbers (Admin › Site Controls › Numbers). One source of truth for the
// admin, the document service, the public API and the CLI. A kind without a saved format keeps its old maker.

export const NUMBER_KINDS = ['order', 'invoice', 'cash_sale', 'quotation', 'purchase_order', 'grn', 'expense', 'rfq', 'ticket'] as const
export type NumberKind = (typeof NUMBER_KINDS)[number]

export const FACTS = ['channel', 'payment', 'region', 'warehouse', 'customer', 'items', 'supplier'] as const
export type Fact = (typeof FACTS)[number]

export const RESTARTS = ['never', 'daily', 'monthly', 'yearly', 'fy'] as const
export type Restart = (typeof RESTARTS)[number]

export const SEPARATORS = ['-', '/', '_', ''] as const
export type Separator = (typeof SEPARATORS)[number]

export const DATE_STYLES = ['yymmdd', 'yyyymmdd', 'ddmmyy', 'ddmmyyyy'] as const
export type DateStyle = (typeof DATE_STYLES)[number]

export type Block =
  | { type: 'text'; value: string }
  | { type: 'year'; digits: 2 | 4 }
  | { type: 'month'; style: 'number' | 'name' }
  | { type: 'date'; style: DateStyle }
  | { type: 'day' }
  | { type: 'week' }
  | { type: 'fy'; style: 'short' | 'dash' }
  | { type: 'time'; seconds: boolean }
  | { type: 'counter'; length: number; start: number; restart: Restart }
  | { type: 'fact'; fact: Fact; letters?: Record<string, string> }

export type BlockType = Block['type']

export const RANDOM_LENGTHS = [4, 5, 6] as const
export type RandomLength = 0 | (typeof RANDOM_LENGTHS)[number]

/** The random ending: always the last part, never moved. 0 = off. */
export interface RandomPart {
  length: RandomLength
  chars: 'mixed' | 'digits'
}

export interface NumberFormat {
  blocks: Block[]
  separator: Separator
  random: RandomPart
}

/** What a maker knows about the entry; a missing fact prints as X. */
export interface EntryFacts {
  channel?: string
  payment?: 'prepaid' | 'cod' | 'credit'
  region?: string
  warehouse?: string
  customer?: 'retail' | 'business' | 'guest'
  items?: number
  supplier?: number
}

/** The store's clock and year: its time zone, and the month its financial year starts (1 = calendar year). */
export interface NumberZone {
  timeZone: string
  fyStartMonth: number
}

export interface SavedKind {
  format: NumberFormat
  since: string
  /** Earlier formats, newest first, so their numbers stay explainable. */
  past?: { format: NumberFormat; from: string; to: string }[]
}

/** site_settings `number_formats`. */
export interface NumberSettings {
  v: 1
  kinds: Partial<Record<NumberKind, SavedKind>>
}

export const NUMBER_SETTINGS_KEY = 'number_formats'
export const MAX_BLOCKS = 10
export const MAX_PAST = 10

// Crockford's 32: no I, L, O or U, so 0/O and 1/I/L can't be mixed up when a number is read aloud or typed.
export const MIXED_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const DIGITS = '0123456789'

export const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const

/** Letters each value of a fact prints as, until the store changes them. */
export const FACT_LETTERS: Partial<Record<Fact, Record<string, string>>> = {
  channel: { online: 'W', app: 'A', counter: 'C', business: 'B', whatsapp: 'H', email: 'E', marketplace: 'M' },
  payment: { prepaid: 'P', cod: 'C', credit: 'R' },
  customer: { retail: 'R', business: 'B', guest: 'G' },
}

/** Facts printed from the entry itself, at a fixed width so a number reads back part by part. */
export const FACT_WIDTH: Partial<Record<Fact, number>> = { region: 2, warehouse: 3, items: 2, supplier: 3 }
