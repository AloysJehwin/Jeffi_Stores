import { describe, it, expect } from 'vitest'
import { allocateNumber, customNumber, withKindFormat, NumberSpaceFull, NUMBER_SETTINGS_KEY, type NumberDb, type NumberFormat } from '../src/numbering'

const ZONE = { timeZone: 'Asia/Kolkata', fyStartMonth: 4 }

// The three statements the allocator sends, kept in memory; every call yields first, as a real pool would.
function fakeDb(opts: { used?: (n: string) => boolean; settings?: string } = {}) {
  const counters = new Map<string, number>()
  const claims = new Set<string>()
  const settings = new Map<string, string>(opts.settings ? [[NUMBER_SETTINGS_KEY, opts.settings]] : [])
  const calls: string[] = []
  const db: NumberDb = {
    async query(text, params = []) {
      await new Promise(r => setTimeout(r, 0))
      const p = params as any[]
      if (text.includes('INSERT INTO entry_counters')) {
        const key = `${p[0]}|${p[1]}`
        const next = counters.has(key) ? Math.max(counters.get(key)! + 1, Number(p[2])) : Number(p[2])
        counters.set(key, next)
        calls.push('counter')
        return { rows: [{ value: String(next) }] }
      }
      if (text.startsWith('SELECT 1 FROM')) return { rows: opts.used?.(p[0]) ? [{}] : [] }
      if (text.includes('INSERT INTO entry_number_claims')) {
        const key = `${p[0]}|${p[1]}`
        if (claims.has(key)) return { rows: [] }
        claims.add(key)
        return { rows: [{}] }
      }
      if (text.includes('FROM site_settings')) return { rows: settings.has(p[0]) ? [{ value: settings.get(p[0]) }] : [] }
      if (text.includes('INSERT INTO site_settings')) {
        settings.set(p[0], p[1])
        return { rows: [] }
      }
      if (text.startsWith('DELETE FROM entry_number_claims')) return { rows: [] }
      throw new Error(`unexpected: ${text}`)
    },
  }
  return { db, counters, claims, settings, calls }
}

const f = (blocks: NumberFormat['blocks'], random: NumberFormat['random']): NumberFormat => ({ blocks, separator: '-', random })
const at = new Date(Date.UTC(2026, 11, 30, 10))

describe('taking a number', () => {
  it('gives 500 simultaneous orders 500 different numbers from a 4-character ending', async () => {
    const { db } = fakeDb()
    const format = f([{ type: 'text', value: 'ORD' }, { type: 'date', style: 'yymmdd' }], { length: 4, chars: 'mixed' })
    const got = await Promise.all(Array.from({ length: 500 }, () => allocateNumber(db, { kind: 'order', format, zone: ZONE, isIndia: true, at })))
    expect(new Set(got.map(g => g.number)).size).toBe(500)
    for (const g of got) expect(g.number).toMatch(/^ORD-261230-[0-9A-HJKMNP-TV-Z]{4,6}$/)
  })

  it('hands out running numbers once each, also when many ask at the same moment', async () => {
    const { db } = fakeDb()
    const format = f([{ type: 'text', value: 'PO' }, { type: 'counter', length: 4, start: 1, restart: 'never' }], { length: 0, chars: 'mixed' })
    const got = await Promise.all(Array.from({ length: 200 }, () => allocateNumber(db, { kind: 'purchase_order', format, zone: ZONE, isIndia: true, at })))
    expect(got.map(g => g.number).sort()).toEqual(Array.from({ length: 200 }, (_, i) => `PO-${String(i + 1).padStart(4, '0')}`))
  })

  it('restarts a daily counter on the store day and starts at the chosen value', async () => {
    const { db, counters } = fakeDb()
    const format = f([{ type: 'date', style: 'yymmdd' }, { type: 'counter', length: 3, start: 100, restart: 'daily' }], { length: 0, chars: 'mixed' })
    const a = await allocateNumber(db, { kind: 'grn', format, zone: ZONE, isIndia: true, at: new Date(Date.UTC(2026, 11, 30, 18, 0)) })
    const b = await allocateNumber(db, { kind: 'grn', format, zone: ZONE, isIndia: true, at: new Date(Date.UTC(2026, 11, 30, 18, 40)) })
    expect([a.number, b.number]).toEqual(['261230-100', '261231-100'])
    expect([...counters.keys()]).toEqual(['grn|D2026-12-30', 'grn|D2026-12-31'])
  })

  it('takes the next running number past one an old format already used', async () => {
    const { db } = fakeDb({ used: n => n === 'EXP-0001' || n === 'EXP-0002' })
    const format = f([{ type: 'text', value: 'EXP' }, { type: 'counter', length: 4, start: 1, restart: 'never' }], { length: 0, chars: 'mixed' })
    expect((await allocateNumber(db, { kind: 'expense', format, zone: ZONE, isIndia: true, at })).number).toBe('EXP-0003')
  })

  it('draws one character more when the short endings keep clashing, and notes it for the store', async () => {
    const { db, settings } = fakeDb({ used: n => n.length === 'ORD-261230-'.length + 4 })
    const format = f([{ type: 'text', value: 'ORD' }, { type: 'date', style: 'yymmdd' }], { length: 4, chars: 'digits' })
    const got = await allocateNumber(db, { kind: 'order', format, zone: ZONE, isIndia: true, at })
    expect(got.widened).toBe(1)
    expect(got.number).toMatch(/^ORD-261230-\d{5}$/)
    expect(settings.get('number_widened_order')).toBe(at.toISOString())
  })

  it('stops after a few tries instead of looping when nothing is free', async () => {
    const { db, calls } = fakeDb({ used: () => true })
    const format = f([{ type: 'text', value: 'PO' }, { type: 'counter', length: 4, start: 1, restart: 'never' }], { length: 0, chars: 'mixed' })
    await expect(allocateNumber(db, { kind: 'purchase_order', format, zone: ZONE, isIndia: true, at })).rejects.toBeInstanceOf(NumberSpaceFull)
    expect(calls.length).toBe(12)
  })

  it('refuses a number longer than the kind allows instead of printing it', async () => {
    const { db } = fakeDb()
    const format = f([{ type: 'text', value: 'SUPPORTDSK' }, { type: 'counter', length: 9, start: 999999999, restart: 'never' }, { type: 'date', style: 'yymmdd' }], { length: 0, chars: 'mixed' })
    await expect(allocateNumber(db, { kind: 'ticket', format, zone: ZONE, isIndia: true, at })).rejects.toBeInstanceOf(NumberSpaceFull)
  })
})

describe('the store number or the old maker', () => {
  it('keeps the old maker when no format is saved or numbering fails', async () => {
    expect(await customNumber(fakeDb().db, 'order', { zone: ZONE, isIndia: true })).toBeNull()
    const broken: NumberDb = { query: async () => { throw new Error('relation "entry_counters" does not exist') } }
    expect(await customNumber(broken, 'order', { zone: ZONE, isIndia: true })).toBeNull()
  })

  it('makes the number in the saved format with what the maker knows', async () => {
    const format = f([{ type: 'text', value: 'S' }, { type: 'fact', fact: 'channel' }, { type: 'fact', fact: 'payment' }, { type: 'date', style: 'yymmdd' }], { length: 5, chars: 'mixed' })
    const settings = JSON.stringify(withKindFormat(null, 'order', format, at))
    const n = await customNumber(fakeDb({ settings }).db, 'order', { zone: ZONE, isIndia: true, at, facts: { channel: 'counter', payment: 'cod' } })
    expect(n).toMatch(/^S-C-C-261230-[0-9A-HJKMNP-TV-Z]{5}$/)
  })
})
