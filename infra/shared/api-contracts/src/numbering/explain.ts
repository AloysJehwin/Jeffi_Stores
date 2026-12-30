import { factLetters } from './render'
import { FACT_WIDTH, MONTH_NAMES, NUMBER_KINDS } from './types'
import type { Block, Fact, NumberFormat, NumberKind, NumberSettings, Restart } from './types'

export type ExplainedPart =
  | { type: 'text'; text: string }
  | { type: 'year' | 'month' | 'day' | 'week' | 'fy'; text: string; value: number }
  | { type: 'date'; text: string; value: string }
  | { type: 'time'; text: string; value: string }
  | { type: 'counter'; text: string; value: number; restart: Restart }
  | { type: 'fact'; text: string; fact: Fact; value: string | number | null }
  | { type: 'random'; text: string }
  | { type: 'madeAt'; text: string; value: string }
  | { type: 'replacementOf'; text: string; value: string }

export interface Explanation {
  kind: NumberKind
  source: 'current' | 'past' | 'legacy'
  since?: string
  parts: ExplainedPart[]
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')
const two = (s: string) => 2000 + Number(s)

function pattern(b: Block): string {
  switch (b.type) {
    case 'text':
      return `(${esc(b.value)})`
    case 'year':
      return `(\\d{${b.digits}})`
    case 'month':
      return b.style === 'name' ? `(${MONTH_NAMES.join('|')})` : '(0[1-9]|1[0-2])'
    case 'date':
      return `(\\d{${b.style.length}})`
    case 'day':
      return '(0[1-9]|[12]\\d|3[01])'
    case 'week':
      return '(0[1-9]|[1-4]\\d|5[0-3])'
    case 'fy':
      return b.style === 'dash' ? '(\\d{2}-\\d{2}|\\d{4})' : '(\\d{4})'
    case 'time':
      return b.seconds ? '(\\d{6})' : '(\\d{4})'
    case 'counter':
      return `(\\d{${b.length},})`
    case 'fact': {
      const w = FACT_WIDTH[b.fact]
      if (b.fact === 'items' || b.fact === 'supplier') return `(\\d{${w}}|X{${w}})`
      if (w) return `([A-Z0-9]{${w}})`
      const all = Object.values(factLetters(b.fact, b.letters)).concat('X')
      return `(${[...new Set(all)].sort((a, z) => z.length - a.length).map(esc).join('|')}|[A-Z]{2})`
    }
  }
}

function dateValue(style: string, t: string): string | null {
  const dmy = style.startsWith('dd')
  const yLen = style.includes('yyyy') ? 4 : 2
  const y = dmy ? t.slice(4) : t.slice(0, yLen)
  const m = dmy ? t.slice(2, 4) : t.slice(yLen, yLen + 2)
  const d = dmy ? t.slice(0, 2) : t.slice(yLen + 2)
  const year = yLen === 2 ? two(y) : Number(y)
  if (Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) return null
  return `${year}-${m}-${d}`
}

function fyStart(t: string): number {
  if (t.includes('-')) return two(t.slice(0, 2))
  const a = Number(t.slice(0, 2))
  const b = Number(t.slice(2))
  return (a + 1) % 100 === b ? 2000 + a : Number(t)
}

function decode(b: Block, t: string): ExplainedPart | null {
  switch (b.type) {
    case 'text':
      return { type: 'text', text: t }
    case 'year':
      return { type: 'year', text: t, value: b.digits === 2 ? two(t) : Number(t) }
    case 'month':
      return { type: 'month', text: t, value: b.style === 'name' ? MONTH_NAMES.indexOf(t as 'JAN') + 1 : Number(t) }
    case 'date': {
      const v = dateValue(b.style, t)
      return v ? { type: 'date', text: t, value: v } : null
    }
    case 'day':
    case 'week':
      return { type: b.type, text: t, value: Number(t) }
    case 'fy':
      return { type: 'fy', text: t, value: fyStart(t) }
    case 'time':
      return { type: 'time', text: t, value: t.match(/\d{2}/g)!.join(':') }
    case 'counter':
      return { type: 'counter', text: t, value: Number(t), restart: b.restart }
    case 'fact': {
      if (/^X+$/.test(t)) return { type: 'fact', text: t, fact: b.fact, value: null }
      if (b.fact === 'items' || b.fact === 'supplier') return { type: 'fact', text: t, fact: b.fact, value: Number(t) }
      if (FACT_WIDTH[b.fact]) return { type: 'fact', text: t, fact: b.fact, value: t }
      const hit = Object.entries(factLetters(b.fact, b.letters)).find(([, v]) => v === t)
      return { type: 'fact', text: t, fact: b.fact, value: hit ? hit[0] : t.toLowerCase() }
    }
  }
}

/** The parts of `input` if `format` could have printed it. */
export function explainWith(format: NumberFormat, input: string): ExplainedPart[] | null {
  const sep = esc(format.separator)
  const pieces = format.blocks.map(pattern)
  if (format.random.length) {
    const set = format.random.chars === 'digits' ? '\\d' : '[0-9A-HJKMNP-TV-Z]'
    pieces.push(`(${set}{${format.random.length},${format.random.length + 2}})`)
  }
  const m = new RegExp(`^${pieces.join(sep)}$`).exec(input)
  if (!m) return null
  const parts: ExplainedPart[] = []
  for (let i = 0; i < format.blocks.length; i++) {
    const p = decode(format.blocks[i], m[i + 1])
    if (!p) return null
    parts.push(p)
  }
  if (format.random.length) parts.push({ type: 'random', text: m[format.blocks.length + 1] })
  return parts
}

const madeAt = (ms: string): ExplainedPart => ({ type: 'madeAt', text: ms, value: new Date(Number(ms)).toISOString() })
const dated = (t: string): ExplainedPart => ({ type: 'date', text: t, value: `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` })

// The numbers stores printed before this tab, so old entries stay readable.
const LEGACY: { kind: NumberKind; re: RegExp; parts: (m: RegExpExecArray) => ExplainedPart[] }[] = [
  { kind: 'order', re: /^RPL-(.+)$/, parts: m => [{ type: 'text', text: 'RPL' }, { type: 'replacementOf', text: m[1], value: m[1] }] },
  { kind: 'order', re: /^ORD-(\d{13})-([A-Z0-9]{6})$/, parts: m => [{ type: 'text', text: 'ORD' }, madeAt(m[1]), { type: 'random', text: m[2] }] },
  {
    kind: 'order',
    re: /^OFF-(\d{13})-([A-Z0-9]{6})$/,
    parts: m => [{ type: 'fact', text: 'OFF', fact: 'channel', value: 'counter' }, madeAt(m[1]), { type: 'random', text: m[2] }],
  },
  { kind: 'cash_sale', re: /^CS-(\d{13})-([A-Z0-9]{6})$/, parts: m => [{ type: 'text', text: 'CS' }, madeAt(m[1]), { type: 'random', text: m[2] }] },
  ...(['PO', 'GRN'] as const).map(p => ({
    kind: (p === 'PO' ? 'purchase_order' : 'grn') as NumberKind,
    re: new RegExp(`^${p}-(\\d{8})-(\\d{4,})$`),
    parts: (m: RegExpExecArray): ExplainedPart[] => [{ type: 'text', text: p }, dated(m[1]), { type: 'counter', text: m[2], value: Number(m[2]), restart: 'daily' }],
  })),
  { kind: 'expense', re: /^EXP-(\d+)$/, parts: m => [{ type: 'text', text: 'EXP' }, { type: 'counter', text: m[1], value: Number(m[1]), restart: 'never' }] },
  ...(['QT', 'RFQ'] as const).map(p => ({
    kind: (p === 'QT' ? 'quotation' : 'rfq') as NumberKind,
    re: new RegExp(`^${p}/(\\d{2}-\\d{2}|\\d{4})/(${MONTH_NAMES.join('|')})/(\\d+)$`),
    parts: (m: RegExpExecArray): ExplainedPart[] => [
      { type: 'text', text: p },
      { type: 'fy', text: m[1], value: fyStart(m[1]) },
      { type: 'month', text: m[2], value: MONTH_NAMES.indexOf(m[2] as 'JAN') + 1 },
      { type: 'counter', text: m[3], value: Number(m[3]), restart: 'monthly' },
    ],
  })),
  {
    kind: 'ticket',
    re: /^SUP-(\d{2})(0[1-9]|1[0-2])-(\d+)$/,
    parts: m => [{ type: 'text', text: 'SUP' }, { type: 'date', text: m[1] + m[2], value: `${two(m[1])}-${m[2]}` }, { type: 'counter', text: m[3], value: Number(m[3]), restart: 'never' }],
  },
  {
    kind: 'invoice',
    re: /^([A-Za-z0-9-]{1,12})\/(\d{2}-\d{2}|\d{4})\/(\d+)$/,
    parts: m => [{ type: 'text', text: m[1] }, { type: 'fy', text: m[2], value: fyStart(m[2]) }, { type: 'counter', text: m[3], value: Number(m[3]), restart: 'fy' }],
  },
]

/** Every way the store's formats, now or before, explain a number. Upper-cased and trimmed first. */
export function explainNumber(raw: string, settings: NumberSettings | null, kinds: readonly NumberKind[] = NUMBER_KINDS): Explanation[] {
  const input = raw.trim().replace(/^#/, '').toUpperCase()
  if (!input || input.length > 40) return []
  const out: Explanation[] = []
  for (const kind of kinds) {
    const saved = settings?.kinds[kind]
    if (!saved) continue
    const now = explainWith(saved.format, input)
    if (now) out.push({ kind, source: 'current', since: saved.since, parts: now })
    for (const past of saved.past ?? []) {
      const p = explainWith(past.format, input)
      if (p) out.push({ kind, source: 'past', since: past.from, parts: p })
    }
  }
  for (const l of LEGACY) {
    if (!kinds.includes(l.kind)) continue
    const m = l.re.exec(input)
    if (m) out.push({ kind: l.kind, source: 'legacy', parts: l.parts(m) })
  }
  return out
}
