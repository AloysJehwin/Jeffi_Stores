import { DIGITS, FACT_LETTERS, FACT_WIDTH, MIXED_ALPHABET, MONTH_NAMES } from './types'
import type { Block, EntryFacts, Fact, NumberFormat, NumberZone, RandomPart, Restart } from './types'

export interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

/** The wall clock of the store's time zone at `at`. */
export function zonedParts(at: Date, timeZone: string): ZonedParts {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const p: Record<string, number> = {}
  for (const x of f.formatToParts(at)) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return { year: p.year, month: p.month, day: p.day, hour: p.hour % 24, minute: p.minute, second: p.second }
}

/** ISO 8601 week of a calendar day. */
export function isoWeek(year: number, month: number, day: number): number {
  const d = new Date(Date.UTC(year, month - 1, day))
  const dow = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dow)
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + 1) / 7)
}

/** The calendar year the financial year of this day starts in. */
export function fyStartYear(p: Pick<ZonedParts, 'year' | 'month'>, fyStartMonth: number): number {
  return p.month >= fyStartMonth ? p.year : p.year - 1
}

/** The counter row a running number takes its next value from. */
export function counterPeriod(restart: Restart, p: ZonedParts, fyStartMonth: number): string {
  const mm = String(p.month).padStart(2, '0')
  const dd = String(p.day).padStart(2, '0')
  if (restart === 'daily') return `D${p.year}-${mm}-${dd}`
  if (restart === 'monthly') return `M${p.year}-${mm}`
  if (restart === 'yearly') return `Y${p.year}`
  if (restart === 'fy') return `F${fyStartYear(p, fyStartMonth)}`
  return '-'
}

function fyText(start: number, style: 'short' | 'dash', fyStartMonth: number): string {
  if (fyStartMonth === 1) return String(start)
  const a = String(start).slice(-2)
  const b = String(start + 1).slice(-2)
  return style === 'dash' ? `${a}-${b}` : `${a}${b}`
}

/** Random characters from a cryptographic source; rejection keeps every character equally likely. */
export function randomChars(length: number, chars: RandomPart['chars']): string {
  const alphabet = chars === 'digits' ? DIGITS : MIXED_ALPHABET
  const limit = 256 - (256 % alphabet.length)
  let out = ''
  while (out.length < length) {
    const buf = new Uint8Array(length * 2)
    globalThis.crypto.getRandomValues(buf)
    for (const b of buf) {
      if (b >= limit) continue
      out += alphabet[b % alphabet.length]
      if (out.length === length) break
    }
  }
  return out
}

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** The letters a fact's value prints as, the store's own first. */
export function factLetters(fact: Fact, letters?: Record<string, string>): Record<string, string> {
  return { ...(FACT_LETTERS[fact] ?? {}), ...(letters ?? {}) }
}

export function factText(block: Extract<Block, { type: 'fact' }>, facts: EntryFacts): string {
  const width = FACT_WIDTH[block.fact]
  const v = facts[block.fact]
  if (block.fact === 'items' || block.fact === 'supplier') {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(10 ** width! - 1, Math.floor(v))) : null
    return n == null ? 'X'.repeat(width!) : String(n).padStart(width!, '0')
  }
  if (width) return clean(String(v ?? '')).slice(0, width).padEnd(width, 'X')
  const map = factLetters(block.fact, block.letters)
  if (v == null || v === '') return 'X'
  const own = map[String(v)]
  if (own) return own
  // A marketplace the store hasn't lettered prints its first two letters.
  return block.fact === 'channel' ? clean(String(v)).slice(0, 2) || 'X' : 'X'
}

export interface RenderContext {
  at: Date
  zone: NumberZone
  facts?: EntryFacts
  counter?: number | null
  /** The financial year the counter belongs to, when the caller already decided it (invoices). */
  fyStart?: number
  /** Characters drawn beyond the format's random length after clashes. */
  extraRandom?: number
  /** A fixed random part, for examples that must not change on every render. */
  random?: string
}

export function blockText(block: Block, ctx: RenderContext, p: ZonedParts): string {
  switch (block.type) {
    case 'text':
      return block.value
    case 'year':
      return block.digits === 2 ? String(p.year).slice(-2) : String(p.year)
    case 'month':
      return block.style === 'name' ? MONTH_NAMES[p.month - 1] : String(p.month).padStart(2, '0')
    case 'date': {
      const y = block.style.includes('yyyy') ? String(p.year) : String(p.year).slice(-2)
      const md = String(p.month).padStart(2, '0')
      const dd = String(p.day).padStart(2, '0')
      return block.style.startsWith('dd') ? dd + md + y : y + md + dd
    }
    case 'day':
      return String(p.day).padStart(2, '0')
    case 'week':
      return String(isoWeek(p.year, p.month, p.day)).padStart(2, '0')
    case 'fy':
      return fyText(ctx.fyStart ?? fyStartYear(p, ctx.zone.fyStartMonth), block.style, ctx.zone.fyStartMonth)
    case 'time': {
      const hm = String(p.hour).padStart(2, '0') + String(p.minute).padStart(2, '0')
      return block.seconds ? hm + String(p.second).padStart(2, '0') : hm
    }
    case 'counter':
      return String(Math.max(0, Math.floor(ctx.counter ?? block.start))).padStart(block.length, '0')
    case 'fact':
      return factText(block, ctx.facts ?? {})
  }
}

/** One number from a format. Pure apart from the random part, which `ctx.random` can fix. */
export function renderNumber(format: NumberFormat, ctx: RenderContext): string {
  const p = zonedParts(ctx.at, ctx.zone.timeZone)
  const parts = format.blocks.map(b => blockText(b, ctx, p))
  if (format.random.length) {
    parts.push(ctx.random ?? randomChars(format.random.length + (ctx.extraRandom ?? 0), format.random.chars))
  }
  return parts.join(format.separator)
}

export function hasCounter(format: NumberFormat): Extract<Block, { type: 'counter' }> | null {
  return (format.blocks.find(b => b.type === 'counter') as Extract<Block, { type: 'counter' }> | undefined) ?? null
}
