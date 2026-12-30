import { describe, it, expect } from 'vitest'
import {
  checkFormat,
  combinations,
  counterPeriod,
  explainNumber,
  formatLength,
  invoiceNumberFrom,
  legacyInvoiceFormat,
  presetsFor,
  randomChars,
  renderNumber,
  withFullDate,
  withKindFormat,
  activeFormat,
  zonedParts,
  isoWeek,
  fyStartOf,
  NUMBER_KINDS,
  MIXED_ALPHABET,
  SaveNumberFormat,
  type NumberFormat,
} from '../src/numbering'

const IN = { timeZone: 'Asia/Kolkata', fyStartMonth: 4 }
const NY = { timeZone: 'America/New_York', fyStartMonth: 1 }
const india = { isIndia: true, zone: IN }
const usa = { isIndia: false, zone: NY }
const fmt = (blocks: NumberFormat['blocks'], random: NumberFormat['random'] = { length: 5, chars: 'mixed' }, separator: NumberFormat['separator'] = '-'): NumberFormat => ({ blocks, separator, random })

describe('rendering', () => {
  it('prints the date and time of the store, not of the server', () => {
    // 30 Dec 2026, 20:00 UTC is already 31 Dec 01:30 in India and still 30 Dec 15:00 in New York.
    const at = new Date(Date.UTC(2026, 11, 30, 20, 0, 5))
    const f = fmt([{ type: 'date', style: 'yymmdd' }, { type: 'time', seconds: true }], { length: 0, chars: 'mixed' })
    expect(renderNumber(f, { at, zone: IN })).toBe('261231-013005')
    expect(renderNumber(f, { at, zone: NY })).toBe('261230-150005')
  })

  it('prints every date part', () => {
    const at = new Date(Date.UTC(2027, 0, 5, 6))
    const f = fmt([{ type: 'year', digits: 4 }, { type: 'year', digits: 2 }, { type: 'month', style: 'name' }, { type: 'month', style: 'number' }, { type: 'day' }, { type: 'week' }, { type: 'date', style: 'ddmmyyyy' }], { length: 0, chars: 'mixed' }, '')
    expect(renderNumber(f, { at, zone: IN })).toBe('202727JAN01050105012027')
  })

  it('takes the financial year by the store region', () => {
    const march = new Date(Date.UTC(2027, 2, 31, 12))
    const april = new Date(Date.UTC(2027, 3, 1, 12))
    const dash = fmt([{ type: 'fy', style: 'dash' }], { length: 0, chars: 'mixed' })
    const short = fmt([{ type: 'fy', style: 'short' }], { length: 0, chars: 'mixed' })
    expect(renderNumber(dash, { at: march, zone: IN })).toBe('26-27')
    expect(renderNumber(dash, { at: april, zone: IN })).toBe('27-28')
    expect(renderNumber(short, { at: april, zone: IN })).toBe('2728')
    // A calendar financial year prints the year itself.
    expect(renderNumber(dash, { at: march, zone: NY })).toBe('2027')
    // An invoice's year comes from its sequence, so number and counter always agree.
    expect(renderNumber(dash, { at: april, zone: IN, fyStart: 2026 })).toBe('26-27')
  })

  it('restarts running numbers per period of the store zone', () => {
    const p = zonedParts(new Date(Date.UTC(2026, 11, 31, 19)), IN.timeZone)
    expect(p).toMatchObject({ year: 2027, month: 1, day: 1 })
    expect(counterPeriod('daily', p, 4)).toBe('D2027-01-01')
    expect(counterPeriod('monthly', p, 4)).toBe('M2027-01')
    expect(counterPeriod('yearly', p, 4)).toBe('Y2027')
    expect(counterPeriod('fy', p, 4)).toBe('F2026')
    expect(counterPeriod('never', p, 4)).toBe('-')
    expect(isoWeek(2027, 1, 1)).toBe(53)
  })

  it('prints facts with the store letters and X for what is unknown', () => {
    const f = fmt([{ type: 'fact', fact: 'channel', letters: { online: 'WEB' } }, { type: 'fact', fact: 'payment' }, { type: 'fact', fact: 'region' }, { type: 'fact', fact: 'items' }, { type: 'fact', fact: 'warehouse' }], { length: 0, chars: 'mixed' })
    const at = new Date()
    expect(renderNumber(f, { at, zone: IN, facts: { channel: 'online', payment: 'cod', region: 'tn', items: 3, warehouse: 'main-1' } })).toBe('WEB-C-TN-03-MAI')
    expect(renderNumber(f, { at, zone: IN, facts: { channel: 'amazon', items: 250 } })).toBe('AM-X-XX-99-XXX')
  })

  it('draws random parts from the 32 characters without look-alikes', () => {
    const s = randomChars(4000, 'mixed')
    expect(s).toMatch(/^[0-9A-HJKMNP-TV-Z]+$/)
    expect(new Set(s).size).toBe(32)
    expect(MIXED_ALPHABET).not.toMatch(/[ILOU]/)
    expect(randomChars(500, 'digits')).toMatch(/^\d{500}$/)
  })

  it('says how many endings a length gives', () => {
    expect(combinations({ length: 4, chars: 'mixed' })).toBe(1048576)
    expect(combinations({ length: 5, chars: 'mixed' })).toBe(33554432)
    expect(combinations({ length: 6, chars: 'mixed' })).toBe(1073741824)
    expect(combinations({ length: 6, chars: 'digits' })).toBe(1000000)
  })
})

describe('checking a format', () => {
  it('accepts every ready-made format of every kind, here and abroad', () => {
    for (const kind of NUMBER_KINDS) for (const p of presetsFor(kind)) {
      expect(checkFormat(kind, p.format, india), `${kind} ${p.id}`).toEqual([])
      expect(checkFormat(kind, p.format, usa), `${kind} ${p.id} abroad`).toEqual([])
    }
  })

  it('refuses a short random part without the full date or a running number that never repeats', () => {
    const f = fmt([{ type: 'text', value: 'ORD' }], { length: 5, chars: 'mixed' })
    expect(checkFormat('order', f, india)).toEqual([{ code: 'randomNeedsDate' }])
    expect(checkFormat('order', withFullDate(f), india)).toEqual([])
    expect(checkFormat('order', fmt([{ type: 'text', value: 'ORD' }], { length: 6, chars: 'mixed' }), india)).toEqual([])
    expect(checkFormat('order', fmt([{ type: 'text', value: 'ORD' }], { length: 6, chars: 'digits' }), india)).toEqual([{ code: 'randomNeedsDate' }])
    const counted = fmt([{ type: 'text', value: 'ORD' }, { type: 'counter', length: 4, start: 1, restart: 'never' }], { length: 4, chars: 'digits' })
    expect(checkFormat('order', counted, india)).toEqual([])
  })

  it('lets the random part go only beside a running number that cannot repeat', () => {
    const off = { length: 0, chars: 'mixed' } as const
    expect(checkFormat('order', fmt([{ type: 'text', value: 'ORD' }], off), india)).toEqual([{ code: 'randomRequired' }])
    expect(checkFormat('order', fmt([{ type: 'counter', length: 4, start: 1, restart: 'daily' }], off), india)).toEqual([{ code: 'counterRepeats', restart: 'daily' }])
    expect(checkFormat('order', fmt([{ type: 'date', style: 'yymmdd' }, { type: 'counter', length: 4, start: 1, restart: 'daily' }], off), india)).toEqual([])
    expect(checkFormat('order', fmt([{ type: 'year', digits: 2 }, { type: 'month', style: 'name' }, { type: 'counter', length: 4, start: 1, restart: 'monthly' }], off), india)).toEqual([])
    expect(checkFormat('order', fmt([{ type: 'fy', style: 'dash' }, { type: 'counter', length: 4, start: 1, restart: 'yearly' }], off), india)).toEqual([{ code: 'counterRepeats', restart: 'yearly' }])
  })

  it('keeps an Indian invoice consecutive, at most 16 characters, not starting with 0', () => {
    expect(checkFormat('invoice', legacyInvoiceFormat('JS'), india)).toEqual([])
    const random = { ...legacyInvoiceFormat('JS'), random: { length: 5, chars: 'mixed' } as const }
    expect(checkFormat('invoice', random, india).map(p => p.code)).toContain('consecutiveRandom')
    const noFy = fmt([{ type: 'text', value: 'INV' }, { type: 'counter', length: 4, start: 1, restart: 'fy' }], { length: 0, chars: 'mixed' })
    expect(checkFormat('invoice', noFy, india)).toEqual([{ code: 'consecutiveFy' }])
    const timed = fmt([{ type: 'text', value: 'INV' }, { type: 'fy', style: 'dash' }, { type: 'time', seconds: false }, { type: 'counter', length: 4, start: 1, restart: 'fy' }], { length: 0, chars: 'mixed' })
    expect(checkFormat('invoice', timed, india)).toContainEqual({ code: 'blockNotAllowed', index: 2 })
    const long = fmt([{ type: 'text', value: 'INVOICEABC' }, { type: 'fy', style: 'dash' }, { type: 'counter', length: 4, start: 1, restart: 'fy' }], { length: 0, chars: 'mixed' }, '/')
    expect(checkFormat('invoice', long, india)).toEqual([{ code: 'tooLong', length: 21, max: 16 }])
    expect(checkFormat('invoice', long, usa)).toEqual([])
    const zero = fmt([{ type: 'month', style: 'number' }, { type: 'fy', style: 'short' }, { type: 'counter', length: 3, start: 1, restart: 'fy' }], { length: 0, chars: 'mixed' })
    expect(checkFormat('invoice', zero, india)).toEqual([{ code: 'invoiceStart' }])
  })

  it('refuses what a kind does not offer, bad letters, two counters and odd text', () => {
    expect(checkFormat('expense', fmt([{ type: 'fact', fact: 'channel' }, { type: 'date', style: 'yymmdd' }]), india)).toEqual([{ code: 'blockNotAllowed', index: 0 }])
    expect(checkFormat('order', { ...presetsFor('order')[0].format, separator: '/' }, india)).toEqual([{ code: 'separator' }])
    const letters = fmt([{ type: 'fact', fact: 'payment', letters: { prepaid: 'C' } }, { type: 'date', style: 'yymmdd' }])
    expect(checkFormat('order', letters, india)).toEqual([{ code: 'letters', index: 0 }])
    const prefix = fmt([{ type: 'fact', fact: 'payment', letters: { prepaid: 'CO' } }, { type: 'date', style: 'yymmdd' }])
    expect(checkFormat('order', prefix, india)).toEqual([{ code: 'letters', index: 0 }])
    expect(checkFormat('order', fmt([{ type: 'text', value: 'ord' }, { type: 'date', style: 'yymmdd' }]), india)).toEqual([{ code: 'text', index: 0 }])
    const two = fmt([{ type: 'counter', length: 2, start: 1, restart: 'never' }, { type: 'counter', length: 2, start: 1, restart: 'never' }])
    expect(checkFormat('order', two, india)).toContainEqual({ code: 'twoCounters' })
  })

  it('counts the length against the strictest place the number goes', () => {
    const f = fmt([{ type: 'text', value: 'SUPPORTDSK' }, { type: 'date', style: 'yyyymmdd' }], { length: 6, chars: 'mixed' })
    expect(formatLength(f, 4)).toBe(26)
    expect(checkFormat('ticket', f, india)).toEqual([{ code: 'tooLong', length: 26, max: 24 }])
    expect(checkFormat('order', f, india)).toEqual([])
  })

  it('reads the save request strictly', () => {
    expect(SaveNumberFormat.safeParse({ kind: 'order', format: presetsFor('order')[0].format }).success).toBe(true)
    expect(SaveNumberFormat.safeParse({ kind: 'order', format: null }).success).toBe(true)
    expect(SaveNumberFormat.safeParse({ kind: 'orders', format: null }).success).toBe(false)
    expect(SaveNumberFormat.safeParse({ kind: 'order', format: { ...presetsFor('order')[0].format, random: { length: 8, chars: 'mixed' } } }).success).toBe(false)
  })
})

describe('saving and invoices', () => {
  it('keeps the replaced format readable and goes back to how it was', () => {
    const a = presetsFor('order')[0].format
    const b = presetsFor('order')[2].format
    const s1 = withKindFormat(null, 'order', a, new Date('2026-12-01T00:00:00Z'))
    const s2 = withKindFormat(s1, 'order', b, new Date('2026-12-10T00:00:00Z'))
    expect(activeFormat(s2, 'order')).toEqual(b)
    expect(s2.kinds.order!.past).toEqual([{ format: a, from: '2026-12-01T00:00:00.000Z', to: '2026-12-10T00:00:00.000Z' }])
    const s3 = withKindFormat(s2, 'order', null, new Date('2026-12-20T00:00:00Z'))
    expect(activeFormat(s3, 'order')).toBeNull()
    expect(s3.kinds.order!.past!.map(p => p.format)).toEqual([b, a])
    expect(withKindFormat(null, 'grn', null, new Date()).kinds).toEqual({})
  })

  it('prints invoices as always until the store sets a format, and the sequence never moves back', () => {
    const at = new Date(Date.UTC(2026, 11, 30, 10))
    expect(invoiceNumberFrom(null, { prefix: 'JS', fy: '26-27', seq: 7, at, zone: IN })).toBe('JS/26-27/007')
    const s = withKindFormat(null, 'invoice', presetsFor('invoice')[1].format, at)
    expect(invoiceNumberFrom(s, { prefix: 'JS', fy: '26-27', seq: 418, at, zone: IN })).toBe('INV-2627-00418')
    expect(invoiceNumberFrom(withKindFormat(null, 'invoice', legacyInvoiceFormat('JS'), at), { prefix: 'X', fy: '26-27', seq: 7, at, zone: IN })).toBe('JS/26-27/007')
    expect(fyStartOf('2026')).toBe(2026)
    expect(fyStartOf('2026-27')).toBe(2026)
  })
})

describe('explaining a number', () => {
  it('reads a number of the current format part by part', () => {
    const f = fmt([{ type: 'text', value: 'ORD' }, { type: 'fact', fact: 'channel' }, { type: 'fact', fact: 'payment' }, { type: 'date', style: 'yymmdd' }, { type: 'counter', length: 3, start: 1, restart: 'daily' }])
    const s = withKindFormat(null, 'order', f, new Date('2026-12-01T00:00:00Z'))
    const n = renderNumber(f, { at: new Date(Date.UTC(2026, 11, 30, 10)), zone: IN, facts: { channel: 'app', payment: 'cod' }, counter: 42, random: 'K7Q2M' })
    expect(n).toBe('ORD-A-C-261230-042-K7Q2M')
    const [e] = explainNumber(` #${n.toLowerCase()} `, s)
    expect(e.kind).toBe('order')
    expect(e.source).toBe('current')
    expect(e.parts).toEqual([
      { type: 'text', text: 'ORD' },
      { type: 'fact', text: 'A', fact: 'channel', value: 'app' },
      { type: 'fact', text: 'C', fact: 'payment', value: 'cod' },
      { type: 'date', text: '261230', value: '2026-12-30' },
      { type: 'counter', text: '042', value: 42, restart: 'daily' },
      { type: 'random', text: 'K7Q2M' },
    ])
  })

  it('reads numbers of an earlier format and the ones stores printed before', () => {
    const a = presetsFor('purchase_order')[0].format
    const s = withKindFormat(withKindFormat(null, 'purchase_order', a, new Date('2026-12-01T00:00:00Z')), 'purchase_order', presetsFor('purchase_order')[1].format, new Date('2026-12-02T00:00:00Z'))
    expect(explainNumber('PO-261201-001-ABCDE', s)[0]).toMatchObject({ kind: 'purchase_order', source: 'past' })
    expect(explainNumber('PO-20261230-0004', null)[0].parts[1]).toEqual({ type: 'date', text: '20261230', value: '2026-12-30' })
    const order = explainNumber('ORD-1798617600000-AB12CD', null)[0]
    expect(order.parts[1]).toEqual({ type: 'madeAt', text: '1798617600000', value: new Date(1798617600000).toISOString() })
    expect(explainNumber('QT/26-27/DEC/12', null)[0]).toMatchObject({ kind: 'quotation', source: 'legacy' })
    expect(explainNumber('JS/26-27/007', null)[0].parts).toEqual([
      { type: 'text', text: 'JS' },
      { type: 'fy', text: '26-27', value: 2026 },
      { type: 'counter', text: '007', value: 7, restart: 'fy' },
    ])
    expect(explainNumber('SUP-2612-0042', null)[0].parts[1]).toEqual({ type: 'date', text: '2612', value: '2026-12' })
    expect(explainNumber('hello', null)).toEqual([])
  })

  it('reads back every ready-made format it prints', () => {
    const at = new Date(Date.UTC(2026, 11, 30, 10))
    for (const kind of NUMBER_KINDS) for (const p of presetsFor(kind)) {
      const s = withKindFormat(null, kind, p.format, at)
      const n = renderNumber(p.format, { at, zone: IN, counter: 7, facts: { channel: 'online' } })
      expect(explainNumber(n, s, [kind]).some(e => e.source === 'current'), `${kind} ${p.id} ${n}`).toBe(true)
    }
  })
})
