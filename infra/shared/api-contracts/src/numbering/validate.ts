import { kindRule } from './rules'
import { factLetters, renderNumber } from './render'
import { FACT_WIDTH, MAX_BLOCKS, RANDOM_LENGTHS, RESTARTS, DATE_STYLES } from './types'
import type { Block, NumberFormat, NumberKind, NumberZone, RandomPart, Restart } from './types'

export type Problem =
  | { code: 'empty' }
  | { code: 'tooManyBlocks'; max: number }
  | { code: 'tooLong'; length: number; max: number }
  | { code: 'text'; index: number }
  | { code: 'separator' }
  | { code: 'blockNotAllowed'; index: number }
  | { code: 'twoCounters' }
  | { code: 'counter'; index: number }
  | { code: 'letters'; index: number }
  | { code: 'random' }
  | { code: 'randomRequired' }
  | { code: 'randomNeedsDate' }
  | { code: 'counterRepeats'; restart: Restart }
  | { code: 'consecutiveRandom' }
  | { code: 'consecutiveCounter' }
  | { code: 'consecutiveFy' }
  | { code: 'invoiceStart' }

const TEXT = /^[A-Z0-9]{1,10}$/
const LETTERS = /^[A-Z0-9]{1,3}$/

/** How many characters a block prints at most. */
export function blockWidth(b: Block, fyStartMonth: number): number {
  switch (b.type) {
    case 'text':
      return b.value.length
    case 'year':
      return b.digits
    case 'month':
      return b.style === 'name' ? 3 : 2
    case 'date':
      return b.style.length
    case 'day':
    case 'week':
      return 2
    case 'fy':
      return fyStartMonth === 1 || b.style === 'short' ? 4 : 5
    case 'time':
      return b.seconds ? 6 : 4
    case 'counter':
      return b.length
    case 'fact':
      return FACT_WIDTH[b.fact] ?? Math.max(1, ...Object.values(factLetters(b.fact, b.letters)).map(v => v.length))
  }
}

export function formatLength(f: NumberFormat, fyStartMonth: number): number {
  const parts = f.blocks.map(b => blockWidth(b, fyStartMonth))
  if (f.random.length) parts.push(f.random.length)
  return parts.reduce((a, n) => a + n, 0) + Math.max(0, parts.length - 1) * f.separator.length
}

/** Different random endings a length gives: 32 or 10 characters to the power of the length. */
export function combinations(r: RandomPart): number {
  return r.length ? (r.chars === 'digits' ? 10 : 32) ** r.length : 0
}

function dateCover(blocks: Block[]) {
  const has = (t: Block['type']) => blocks.some(b => b.type === t)
  const date = has('date')
  const year = date || has('year')
  const anyYear = year || has('fy')
  const month = date || has('month')
  const day = date || has('day')
  return { year, fy: has('fy'), month: anyYear && month, full: date || (anyYear && month && day) }
}

/** A running number that can't print the same value twice: it never restarts, or the date tells its periods apart. */
export function counterNeverRepeats(f: NumberFormat): boolean {
  const c = f.blocks.find(b => b.type === 'counter') as Extract<Block, { type: 'counter' }> | undefined
  if (!c) return false
  const d = dateCover(f.blocks)
  return c.restart === 'never' || (c.restart === 'daily' && d.full) || (c.restart === 'monthly' && d.month) ||
    (c.restart === 'yearly' && d.year) || (c.restart === 'fy' && d.fy)
}

export function hasFullDate(f: NumberFormat): boolean {
  return dateCover(f.blocks).full
}

/** Everything that keeps a format from being saved, in the order the tab lists it. */
export function checkFormat(kind: NumberKind, f: NumberFormat, opts: { isIndia: boolean; zone: NumberZone }): Problem[] {
  const rule = kindRule(kind, opts.isIndia)
  const out: Problem[] = []
  if (!f.blocks.length && !f.random.length) return [{ code: 'empty' }]
  if (f.blocks.length > MAX_BLOCKS) out.push({ code: 'tooManyBlocks', max: MAX_BLOCKS })
  if (!rule.separators.includes(f.separator)) out.push({ code: 'separator' })
  let counters = 0
  f.blocks.forEach((b, index) => {
    if (!rule.blocks.includes(b.type) || (b.type === 'fact' && !rule.facts.includes(b.fact))) {
      out.push({ code: 'blockNotAllowed', index })
      return
    }
    if (b.type === 'text' && !TEXT.test(b.value)) out.push({ code: 'text', index })
    if (b.type === 'date' && !DATE_STYLES.includes(b.style)) out.push({ code: 'blockNotAllowed', index })
    if (b.type === 'counter') {
      counters++
      const ok = Number.isInteger(b.length) && b.length >= 1 && b.length <= 9 && Number.isInteger(b.start) && b.start >= 1 &&
        b.start < 10 ** 9 && RESTARTS.includes(b.restart)
      if (!ok) out.push({ code: 'counter', index })
    }
    if (b.type === 'fact' && b.letters) {
      const vals = Object.values(factLetters(b.fact, b.letters))
      const bad = vals.some(v => !LETTERS.test(v)) || new Set(vals).size !== vals.length ||
        vals.some(a => vals.some(z => z !== a && z.startsWith(a)))
      if (bad) out.push({ code: 'letters', index })
    }
  })
  if (counters > 1) out.push({ code: 'twoCounters' })
  if (f.random.length && (!RANDOM_LENGTHS.includes(f.random.length as 4) || !['mixed', 'digits'].includes(f.random.chars))) {
    out.push({ code: 'random' })
  }

  const counter = f.blocks.find(b => b.type === 'counter') as Extract<Block, { type: 'counter' }> | undefined
  if (rule.consecutive) {
    if (f.random.length) out.push({ code: 'consecutiveRandom' })
    if (!counter || counter.restart !== 'fy') out.push({ code: 'consecutiveCounter' })
    if (!dateCover(f.blocks).fy) out.push({ code: 'consecutiveFy' })
    if (opts.isIndia) {
      const sample = renderNumber(f, { at: new Date(Date.UTC(2027, 0, 5, 6)), zone: opts.zone, counter: 1 })
      if (/^[0/-]/.test(sample)) out.push({ code: 'invoiceStart' })
    }
  } else if (!f.random.length) {
    if (!counter) out.push({ code: 'randomRequired' })
    else if (!counterNeverRepeats(f)) out.push({ code: 'counterRepeats', restart: counter.restart })
  } else if (!counterNeverRepeats(f) && (f.random.length < 6 || f.random.chars === 'digits') && !hasFullDate(f)) {
    out.push({ code: 'randomNeedsDate' })
  }

  const length = formatLength(f, opts.zone.fyStartMonth)
  if (length > rule.max) out.push({ code: 'tooLong', length, max: rule.max })
  return out
}

/** The one-tap fix of "needs the date": a compact date before the random ending, the rest kept. */
export function withFullDate(f: NumberFormat): NumberFormat {
  if (hasFullDate(f)) return f
  const blocks = f.blocks.filter(b => b.type !== 'year' && b.type !== 'month' && b.type !== 'day')
  return { ...f, blocks: [...blocks, { type: 'date', style: 'yymmdd' }] }
}
