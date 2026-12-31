import {
  CHANNEL_VALUES,
  FACT_VALUES,
  MONTH_NAMES,
  fyStartYear,
  hasCounter,
  kindRule,
  legacyInvoiceFormat,
  renderNumber,
  zonedParts,
  type Block,
  type BlockType,
  type EntryFacts,
  type Fact,
  type NumberFormat,
  type NumberKind,
  type NumberZone,
} from '@jeffi/api-contracts'

// Made-up entries the tab prints its examples for: an online paid order, a cash-on-delivery one, a counter sale.
export const SAMPLES: { id: 'online' | 'cod' | 'counter'; facts: EntryFacts }[] = [
  { id: 'online', facts: { channel: 'online', payment: 'prepaid', region: '33', customer: 'retail', items: 2, warehouse: 'MAIN', supplier: 12 } },
  { id: 'cod', facts: { channel: 'app', payment: 'cod', region: '29', customer: 'retail', items: 1, warehouse: 'MAIN', supplier: 4 } },
  { id: 'counter', facts: { channel: 'counter', payment: 'prepaid', customer: 'business', items: 5, warehouse: 'SHOP', supplier: 7 } },
]

export function example(format: NumberFormat, zone: NumberZone, facts: EntryFacts = SAMPLES[0].facts, at = new Date()): string {
  const c = hasCounter(format)
  return renderNumber(format, { at, zone, facts, counter: c ? c.start : undefined })
}

const pad = (n: number, w: number) => String(n).padStart(w, '0')
const twoYears = (y: number) => `${pad(y % 100, 2)}-${pad((y + 1) % 100, 2)}`

/** What the store printed before it chose a format, as an example of today. */
export function legacyExample(kind: NumberKind, zone: NumberZone, invoicePrefix: string, at = new Date()): string {
  const p = zonedParts(at, zone.timeZone)
  const ymd = `${p.year}${pad(p.month, 2)}${pad(p.day, 2)}`
  const fy = zone.fyStartMonth === 1 ? String(p.year) : twoYears(fyStartYear(p, zone.fyStartMonth))
  const mon = MONTH_NAMES[p.month - 1]
  switch (kind) {
    case 'order': return `ORD-${at.getTime()}-K7Q2MA`
    case 'invoice': return example(legacyInvoiceFormat(invoicePrefix || 'JS'), zone, undefined, at)
    case 'cash_sale': return `CS-${at.getTime()}-K7Q2MA`
    case 'purchase_order': return `PO-${ymd}-0001`
    case 'grn': return `GRN-${ymd}-0001`
    case 'expense': return 'EXP-0001'
    case 'quotation': return `QT/${fy}/${mon}/1`
    case 'rfq': return `RFQ/${fy}/${mon}/1`
    case 'ticket': return `SUP-${pad(p.year % 100, 2)}${pad(p.month, 2)}-0001`
  }
}

/** A new part with sensible settings; null when the kind does not offer it. */
export function blankBlock(kind: NumberKind, type: BlockType | `fact:${Fact}`, isIndia: boolean): Block | null {
  const rule = kindRule(kind, isIndia)
  if (type.startsWith('fact:')) {
    const fact = type.slice(5) as Fact
    return rule.facts.includes(fact) ? { type: 'fact', fact } : null
  }
  if (!rule.blocks.includes(type as BlockType)) return null
  switch (type as BlockType) {
    case 'text': return { type: 'text', value: 'A' }
    case 'year': return { type: 'year', digits: 2 }
    case 'month': return { type: 'month', style: 'number' }
    case 'date': return { type: 'date', style: 'yymmdd' }
    case 'day': return { type: 'day' }
    case 'week': return { type: 'week' }
    case 'fy': return { type: 'fy', style: 'dash' }
    case 'time': return { type: 'time', seconds: false }
    case 'counter': return { type: 'counter', length: 4, start: 1, restart: rule.consecutive ? 'fy' : 'never' }
    default: return null
  }
}

/** The parts a kind offers to add: plain blocks first, then the facts it knows. */
export function addable(kind: NumberKind, isIndia: boolean, format: NumberFormat): (BlockType | `fact:${Fact}`)[] {
  const rule = kindRule(kind, isIndia)
  const blocks = rule.blocks.filter(b => b !== 'fact' && !(b === 'counter' && hasCounter(format)))
  const facts = rule.blocks.includes('fact') ? rule.facts.filter(f => !format.blocks.some(b => b.type === 'fact' && b.fact === f)) : []
  return [...blocks, ...facts.map(f => `fact:${f}` as const)]
}

/** The values a fact can take, for its letters; the open-ended ones (region, items) have none. */
export function factValues(kind: NumberKind, fact: Fact): readonly string[] {
  // Each marketplace prints the first two letters of its name, so it has no letters to set here.
  if (fact === 'channel') return (CHANNEL_VALUES[kind] ?? []).filter(v => v !== 'marketplace')
  return fact === 'payment' || fact === 'customer' ? FACT_VALUES[fact] : []
}
