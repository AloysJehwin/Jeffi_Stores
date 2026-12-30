import { allocateNumber, readNumberSettings, type NumberDb } from './allocate'
import { renderNumber } from './render'
import { MAX_PAST } from './types'
import type { EntryFacts, NumberFormat, NumberKind, NumberSettings, NumberZone } from './types'

/** The settings after a kind's format changed; the one it replaces stays readable among the past ones. */
export function withKindFormat(prev: NumberSettings | null, kind: NumberKind, format: NumberFormat | null, at: Date): NumberSettings {
  const kinds = { ...(prev?.kinds ?? {}) }
  const old = kinds[kind]
  const was = old && isActive(old.format) ? [{ format: old.format, from: old.since, to: at.toISOString() }] : []
  const past = [...was, ...(old?.past ?? [])].slice(0, MAX_PAST)
  // Back to how it was keeps an empty format: the old maker returns, the saved formats stay so their numbers still read.
  if (format || past.length) kinds[kind] = { format: format ?? NO_FORMAT, since: at.toISOString(), ...(past.length ? { past } : {}) }
  else delete kinds[kind]
  return { v: 1, kinds }
}

export const NO_FORMAT: NumberFormat = { blocks: [], separator: '-', random: { length: 0, chars: 'mixed' } }

const isActive = (f: NumberFormat | undefined): f is NumberFormat => !!f && (f.blocks.length > 0 || f.random.length > 0)

/** A kind's format, or null when the store keeps the old maker. */
export function activeFormat(s: NumberSettings | null, kind: NumberKind): NumberFormat | null {
  const f = s?.kinds[kind]?.format
  return isActive(f) ? f : null
}

export interface MakeContext {
  zone: NumberZone
  isIndia: boolean
  /** A function is called only when the kind has a format, so a fact that costs a read costs nothing before. */
  facts?: EntryFacts | (() => Promise<EntryFacts>)
  at?: Date
}

/**
 * The store's own number for a new entry, or null to keep today's maker: no format saved, or no free number (logged).
 * Never throws, so a numbering fault can't stop a checkout or a purchase order.
 */
export async function customNumber(db: NumberDb, kind: NumberKind, ctx: MakeContext): Promise<string | null> {
  try {
    const format = activeFormat(await readNumberSettings(db), kind)
    if (!format) return null
    const facts = typeof ctx.facts === 'function' ? await ctx.facts() : ctx.facts
    return (await allocateNumber(db, { kind, format, ...ctx, facts })).number
  } catch (err) {
    console.error('[numbering]', kind, (err as Error).message)
    return null
  }
}

/** '26-27', '2026-27' or '2026' → the year the financial year starts in. */
export function fyStartOf(fy: string): number | undefined {
  const m = /^(\d{2}|\d{4})(?:-\d{2,4})?$/.exec(fy.trim())
  if (!m) return undefined
  return m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1])
}

/**
 * An invoice number from its financial year's running number: the store's format, else prefix/FY/NNN as always.
 * The sequence stays the caller's (consecutive, from the invoices themselves), so a new format never moves it back.
 */
export function invoiceNumberFrom(s: NumberSettings | null, a: { prefix: string; fy: string; seq: number; at: Date; zone: NumberZone }): string {
  const format = activeFormat(s, 'invoice')
  if (!format) return `${a.prefix}/${a.fy}/${String(a.seq).padStart(3, '0')}`
  return renderNumber(format, { at: a.at, zone: a.zone, counter: a.seq, fyStart: fyStartOf(a.fy) })
}
