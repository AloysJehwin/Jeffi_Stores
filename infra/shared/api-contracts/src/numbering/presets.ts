import { KIND_RULES } from './rules'
import type { Block, NumberFormat, NumberKind } from './types'

export const KIND_PREFIX: Record<NumberKind, string> = {
  order: 'ORD',
  invoice: 'INV',
  cash_sale: 'CS',
  quotation: 'QT',
  purchase_order: 'PO',
  grn: 'GRN',
  expense: 'EXP',
  rfq: 'RFQ',
  ticket: 'SUP',
}

export const PRESET_IDS = ['dateCounter', 'channelDate', 'shortRandom', 'yearCounter', 'monthCounter', 'fyCounter', 'fyCompact'] as const
export type PresetId = (typeof PRESET_IDS)[number]

const R5 = { length: 5, chars: 'mixed' } as const

/** The ready-made formats a kind can start from; every one but an invoice's ends in a random part. */
export function presetsFor(kind: NumberKind, prefix = KIND_PREFIX[kind]): { id: PresetId; format: NumberFormat }[] {
  const text: Block = { type: 'text', value: prefix }
  if (KIND_RULES[kind].consecutive) {
    return [
      { id: 'fyCounter', format: { blocks: [text, { type: 'fy', style: 'dash' }, { type: 'counter', length: 4, start: 1, restart: 'fy' }], separator: '/', random: { length: 0, chars: 'mixed' } } },
      { id: 'fyCompact', format: { blocks: [text, { type: 'fy', style: 'short' }, { type: 'counter', length: 5, start: 1, restart: 'fy' }], separator: '-', random: { length: 0, chars: 'mixed' } } },
    ]
  }
  const sep = '-' as const
  const list: { id: PresetId; format: NumberFormat }[] = [
    { id: 'dateCounter', format: { blocks: [text, { type: 'date', style: 'yymmdd' }, { type: 'counter', length: 3, start: 1, restart: 'daily' }], separator: sep, random: R5 } },
  ]
  if (KIND_RULES[kind].facts.includes('channel')) {
    list.push({ id: 'channelDate', format: { blocks: [text, { type: 'fact', fact: 'channel' }, { type: 'date', style: 'yymmdd' }], separator: sep, random: R5 } })
  }
  list.push(
    { id: 'shortRandom', format: { blocks: [text], separator: sep, random: { length: 6, chars: 'mixed' } } },
    { id: 'yearCounter', format: { blocks: [text, { type: 'year', digits: 4 }, { type: 'counter', length: 5, start: 1, restart: 'yearly' }], separator: sep, random: R5 } },
    { id: 'monthCounter', format: { blocks: [text, { type: 'year', digits: 2 }, { type: 'month', style: 'number' }, { type: 'counter', length: 4, start: 1, restart: 'monthly' }], separator: sep, random: R5 } },
  )
  return list
}

/**
 * Today's invoice number as a format: prefix / financial year / running number of at least 3 digits. Saving it
 * unchanged prints exactly what the store printed before.
 */
export function legacyInvoiceFormat(prefix: string): NumberFormat {
  return {
    blocks: [{ type: 'text', value: prefix }, { type: 'fy', style: 'dash' }, { type: 'counter', length: 3, start: 1, restart: 'fy' }],
    separator: '/',
    random: { length: 0, chars: 'mixed' },
  }
}
