import { kindRule } from './rules'
import { counterPeriod, hasCounter, renderNumber, zonedParts } from './render'
import { NUMBER_SETTINGS_KEY } from './types'
import type { EntryFacts, NumberFormat, NumberKind, NumberSettings, NumberZone } from './types'

/** A pool, not a transaction client: the counter and the claim commit at once, so checkout never waits on them. */
export interface NumberDb {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>
}

export interface AllocateInput {
  kind: NumberKind
  format: NumberFormat
  zone: NumberZone
  isIndia: boolean
  facts?: EntryFacts
  at?: Date
}

export interface Allocated {
  number: string
  /** Characters drawn beyond the format's random length because the shorter ones clashed. */
  widened: number
}

export class NumberSpaceFull extends Error {
  constructor(readonly kind: NumberKind) {
    super(`no free ${kind} number`)
  }
}

const TRIES = 12
// After this many clashes in a row the random part grows by one character, at most twice.
const WIDEN_AFTER = 3
const MAX_WIDEN = 2

export async function nextCounter(db: NumberDb, kind: NumberKind, period: string, start: number): Promise<number> {
  const r = await db.query(
    `INSERT INTO entry_counters (kind, period, value, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (kind, period) DO UPDATE SET value = GREATEST(entry_counters.value + 1, $3::bigint), updated_at = now()
     RETURNING value`,
    [kind, period, start]
  )
  return Number(r.rows[0].value)
}

async function taken(db: NumberDb, kind: NumberKind, n: string): Promise<boolean> {
  const { table, column } = kindRule(kind, false)
  const r = await db.query(`SELECT 1 FROM ${table} WHERE ${column} = $1 LIMIT 1`, [n])
  return r.rows.length > 0
}

/** The number is ours once this row exists: two pods drawing the same one can't both get it. */
async function claim(db: NumberDb, kind: NumberKind, n: string): Promise<boolean> {
  const r = await db.query(
    `INSERT INTO entry_number_claims (kind, number, claimed_at) VALUES ($1, $2, now()) ON CONFLICT DO NOTHING RETURNING 1`,
    [kind, n]
  )
  return r.rows.length > 0
}

/**
 * A new number for an entry in the store's format. Running numbers come from entry_counters, random parts from a
 * cryptographic source; a number already used (now or by an older format) is drawn again. Throws NumberSpaceFull
 * only when every try clashed, and the caller then keeps its old maker.
 */
export async function allocateNumber(db: NumberDb, input: AllocateInput): Promise<Allocated> {
  const at = input.at ?? new Date()
  const { format, kind } = input
  const max = kindRule(kind, input.isIndia).max
  const counter = hasCounter(format)
  const p = zonedParts(at, input.zone.timeZone)
  let value: number | null = null
  let widened = 0
  let clashes = 0
  for (let i = 0; i < TRIES; i++) {
    // A random part draws again on a clash; a format without one takes the next running number.
    if (counter && (value == null || !format.random.length)) {
      value = await nextCounter(db, kind, counterPeriod(counter.restart, p, input.zone.fyStartMonth), counter.start)
    }
    if (format.random.length && clashes >= WIDEN_AFTER && widened < MAX_WIDEN) {
      widened++
      clashes = 0
    }
    const n = renderNumber(format, { at, zone: input.zone, facts: input.facts, counter: value, extraRandom: widened })
    if (n.length > max) {
      if (widened) {
        widened--
        continue
      }
      throw new NumberSpaceFull(kind)
    }
    if ((await taken(db, kind, n)) || !(await claim(db, kind, n))) {
      clashes++
      continue
    }
    if (widened) await noteWidened(db, kind, at).catch(() => {})
    if (Math.random() < 0.01) await pruneClaims(db).catch(() => {})
    return { number: n, widened }
  }
  throw new NumberSpaceFull(kind)
}

/** The tab tells the store when a day's numbers ran short and one character more was drawn. */
async function noteWidened(db: NumberDb, kind: NumberKind, at: Date): Promise<void> {
  await db.query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [`number_widened_${kind}`, at.toISOString()]
  )
}

// A claim only matters until its entry is saved; after that the entry's own UNIQUE column answers.
async function pruneClaims(db: NumberDb): Promise<void> {
  await db.query(`DELETE FROM entry_number_claims WHERE claimed_at < now() - interval '2 days'`)
}

export function parseNumberSettings(raw: string | null | undefined): NumberSettings | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw)
    return v && v.v === 1 && v.kinds && typeof v.kinds === 'object' ? (v as NumberSettings) : null
  } catch {
    return null
  }
}

export async function readNumberSettings(db: NumberDb): Promise<NumberSettings | null> {
  const r = await db.query(`SELECT value FROM site_settings WHERE key = $1`, [NUMBER_SETTINGS_KEY])
  return parseNumberSettings(r.rows[0]?.value)
}
