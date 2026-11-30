import { describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { ManualBill, addManualBill, deleteManualBill, listManualBills, syncRows } from '@controller/lib/costs/manual'
import { COST_SOURCES } from '@controller/lib/costs/types'

const T1 = '11111111-1111-4111-8111-111111111111'
const base = { provider: 'google', category: 'ai', from: '2026-11-01', amount: 10, currency: 'USD' }

/** A pool whose query answers with `rows` (and `rowCount`), recording every call. */
function fakePool(rows: Record<string, unknown>[] = [], rowCount?: number | null) {
  const query = vi.fn(async (..._args: [string, unknown[]?]) => ({ rows, rowCount: rowCount === undefined ? rows.length : rowCount }))
  return { pool: { query } as unknown as Pool, query }
}

describe('ManualBill', () => {
  it('accepts a bill and fills the defaults', () => {
    const r = ManualBill.safeParse(base)
    expect(r.success).toBe(true)
    expect(r.data).toMatchObject({ provider: 'google', service: '', ref: '', amount: 10, currency: 'USD' })
  })

  it('trims and lower-cases the provider and trims the text', () => {
    const r = ManualBill.parse({ ...base, provider: '  Google Cloud ', service: ' Gemini ', ref: ' INV-1 ', note: ' hi ' })
    expect(r).toMatchObject({ provider: 'google cloud', service: 'Gemini', ref: 'INV-1', note: 'hi' })
  })

  it('takes a store, a null store, an end day and a null note', () => {
    expect(ManualBill.safeParse({ ...base, tenantId: T1, to: '2026-11-30', note: null }).success).toBe(true)
    expect(ManualBill.safeParse({ ...base, tenantId: null, to: null }).success).toBe(true)
  })

  it('accepts a period that ends the day it starts, and a credit', () => {
    expect(ManualBill.safeParse({ ...base, to: '2026-11-01' }).success).toBe(true)
    expect(ManualBill.safeParse({ ...base, amount: -50 }).success).toBe(true)
  })

  it('rejects a period that ends before it starts, pointing at `to`', () => {
    const r = ManualBill.safeParse({ ...base, to: '2026-10-31' })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]).toMatchObject({ message: 'The period ends before it starts', path: ['to'] })
  })

  it.each([
    ['empty provider', { provider: '' }],
    ['provider with symbols', { provider: 'bad!' }],
    ['provider over 32 characters', { provider: 'a'.repeat(33) }],
    ['provider starting with a dash', { provider: '-aws' }],
    ['unknown category', { category: 'nope' }],
    ['bad from day', { from: '01/11/2026' }],
    ['bad to day', { to: 'soon' }],
    ['non-numeric amount', { amount: '10' }],
    ['NaN amount', { amount: Number.NaN }],
    ['amount over the cap', { amount: 10_000_001 }],
    ['amount under the floor', { amount: -10_000_001 }],
    ['unsupported currency', { currency: 'EUR' }],
    ['store that is not a uuid', { tenantId: 'acme' }],
    ['service over 160 characters', { service: 's'.repeat(161) }],
    ['ref over 160 characters', { ref: 'r'.repeat(161) }],
    ['note over 1000 characters', { note: 'n'.repeat(1001) }],
  ])('rejects %s', (_name, over) => {
    expect(ManualBill.safeParse({ ...base, ...over }).success).toBe(false)
  })

  it('rejects a missing required field', () => {
    for (const k of ['provider', 'category', 'from', 'amount', 'currency']) {
      expect(ManualBill.safeParse(Object.fromEntries(Object.entries(base).filter(([key]) => key !== k))).success).toBe(false)
    }
  })
})

describe('addManualBill', () => {
  it('records a dollar bill at the rate, with the period end and the actor', async () => {
    const { pool, query } = fakePool([{ id: 'bill-1' }])
    const input = ManualBill.parse({ ...base, service: 'Gemini', tenantId: T1, to: '2026-11-30', amount: 1.23456, ref: 'INV-9', note: 'Nov' })
    expect(await addManualBill(pool, input, 'ops@jeffi.test', 88)).toEqual({ id: 'bill-1' })
    expect(String(query.mock.calls[0][0])).toMatch(/INSERT INTO platform_costs[\s\S]*'manual'[\s\S]*RETURNING id::text AS id/)
    expect(query.mock.calls[0][1]).toEqual(['google', 'Gemini', 'ai', T1, '2026-11-01', '2026-11-30', 1.23456, 'USD', 88, 108.6413, 'INV-9', 'Nov', 'ops@jeffi.test'])
  })

  it('stores a one-day bill with no period end, a rupee bill at 1, and no store, note or actor as null', async () => {
    const { pool, query } = fakePool([{ id: 'bill-2' }])
    const same = ManualBill.parse({ ...base, currency: 'INR', amount: 500, to: '2026-11-01' })
    await addManualBill(pool, same, null, 88)
    expect(query.mock.calls[0][1]).toEqual(['google', '', 'ai', null, '2026-11-01', null, 500, 'INR', 1, 500, '', null, null])
    const open = ManualBill.parse({ ...base, currency: 'INR', to: null })
    await addManualBill(pool, open, null, 88)
    expect((query.mock.calls[1][1] as unknown[])[5]).toBeNull()
  })

  it('stores a credit as a negative amount whichever sign was typed', async () => {
    const { pool, query } = fakePool([{ id: 'c' }])
    await addManualBill(pool, ManualBill.parse({ ...base, category: 'credits', currency: 'INR', amount: 500 }), null, 88)
    await addManualBill(pool, ManualBill.parse({ ...base, category: 'credits', currency: 'INR', amount: -500 }), null, 88)
    for (const i of [0, 1]) {
      const p = query.mock.calls[i][1] as unknown[]
      expect([p[6], p[9]]).toEqual([-500, -500])
    }
    await addManualBill(pool, ManualBill.parse({ ...base, category: 'credits', amount: 2 }), null, 88)
    expect((query.mock.calls[2][1] as unknown[]).slice(6, 10)).toEqual([-2, 'USD', 88, -176])
  })

  it('leaves a non-credit amount as typed', async () => {
    const { pool, query } = fakePool([{ id: 'c' }])
    await addManualBill(pool, ManualBill.parse({ ...base, currency: 'INR', amount: -7 }), null, 88)
    expect((query.mock.calls[0][1] as unknown[])[6]).toBe(-7)
  })

  it('refuses an unsupported currency without a query', async () => {
    const { pool, query } = fakePool([{ id: 'x' }])
    const input = { ...ManualBill.parse(base), currency: 'EUR' } as unknown as Parameters<typeof addManualBill>[1]
    await expect(addManualBill(pool, input, null, 88)).rejects.toThrow('Unsupported bill currency EUR')
    expect(query).not.toHaveBeenCalled()
  })

  it('passes a database error through', async () => {
    const query = vi.fn(async () => {
      throw Object.assign(new Error('fk'), { code: '23503' })
    })
    await expect(addManualBill({ query } as unknown as Pool, ManualBill.parse(base), null, 88)).rejects.toMatchObject({ code: '23503' })
  })
})

describe('deleteManualBill', () => {
  it('deletes a hand-entered bill only', async () => {
    const { pool, query } = fakePool([], 1)
    expect(await deleteManualBill(pool, 'bill-1')).toBe(true)
    expect(String(query.mock.calls[0][0])).toContain("source = 'manual'")
    expect(query.mock.calls[0][1]).toEqual(['bill-1'])
  })

  it('is false when nothing matched, a synced row included', async () => {
    expect(await deleteManualBill(fakePool([], 0).pool, 'bill-1')).toBe(false)
    expect(await deleteManualBill(fakePool([], null).pool, 'bill-1')).toBe(false)
  })
})

describe('listManualBills', () => {
  const dbRow = {
    id: 'b1',
    provider: 'google',
    service: 'Gemini',
    category: 'ai',
    tenant_id: T1,
    from: '2026-11-01',
    to: '2026-11-30',
    amount: '10.5',
    currency: 'USD',
    amount_inr: '924',
    ref: 'INV-1',
    note: 'Nov',
    created_by: 'ops@jeffi.test',
    created_at: new Date('2026-11-05T10:00:00Z'),
  }

  it('maps rows: numbers, null for missing store, note and actor, an ISO created_at', async () => {
    const bare = { ...dbRow, id: 'b2', tenant_id: undefined, note: undefined, created_by: undefined, created_at: '2026-11-06T08:30:00+05:30' }
    const { pool } = fakePool([dbRow, bare])
    expect(await listManualBills(pool)).toEqual([
      { id: 'b1', provider: 'google', service: 'Gemini', category: 'ai', tenant_id: T1, from: '2026-11-01', to: '2026-11-30', amount: 10.5, currency: 'USD', amount_inr: 924, ref: 'INV-1', note: 'Nov', created_by: 'ops@jeffi.test', created_at: '2026-11-05T10:00:00.000Z' },
      { id: 'b2', provider: 'google', service: 'Gemini', category: 'ai', tenant_id: null, from: '2026-11-01', to: '2026-11-30', amount: 10.5, currency: 'USD', amount_inr: 924, ref: 'INV-1', note: null, created_by: null, created_at: '2026-11-06T03:00:00.000Z' },
    ])
  })

  it('lists every bill without a range', async () => {
    const { pool, query } = fakePool([])
    expect(await listManualBills(pool)).toEqual([])
    expect(query.mock.calls[0][1]).toEqual([])
    expect(String(query.mock.calls[0][0])).not.toContain('$1')
    expect(String(query.mock.calls[0][0])).toContain("source = 'manual'")
  })

  it('filters to the bills that overlap the range', async () => {
    const { pool, query } = fakePool([])
    await listManualBills(pool, { from: '2026-11-01', to: '2026-11-30' })
    expect(query.mock.calls[0][1]).toEqual(['2026-11-01', '2026-11-30'])
    const sql = String(query.mock.calls[0][0])
    expect(sql).toContain('day <= $2::date')
    expect(sql).toContain('COALESCE(period_end, day) >= $1::date')
  })
})

describe('syncRows', () => {
  it('asks for the five sources and maps each last sync', async () => {
    const { pool, query } = fakePool([
      { source: 'aws', last_run_at: new Date('2026-11-29T01:00:00Z'), last_ok_at: '2026-11-28T01:00:00Z', last_error: 'denied', rows: 12, range_from: '2026-10-25', range_to: '2026-11-28', amount_inr: '123.45' },
      { source: 'twilio', last_run_at: null, last_ok_at: null, last_error: undefined, rows: null, range_from: undefined, range_to: undefined, amount_inr: null },
    ])
    expect(await syncRows(pool)).toEqual([
      { source: 'aws', last_run_at: '2026-11-29T01:00:00.000Z', last_ok_at: '2026-11-28T01:00:00.000Z', last_error: 'denied', rows: 12, range_from: '2026-10-25', range_to: '2026-11-28', amount_inr: 123.45 },
      { source: 'twilio', last_run_at: null, last_ok_at: null, last_error: null, rows: 0, range_from: null, range_to: null, amount_inr: 0 },
    ])
    expect(query.mock.calls[0][1]).toEqual([COST_SOURCES])
  })
})
