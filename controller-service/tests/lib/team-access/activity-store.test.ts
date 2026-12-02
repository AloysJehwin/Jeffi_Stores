import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ calls: [] as { sql: string; p: any[] }[], rows: [] as any[], rowCount: 0 }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async (sql: string, p: any[] = []) => (h.calls.push({ sql, p }), { rowCount: h.rowCount, rows: [] })),
  queryMany: vi.fn(async (sql: string, p: any[] = []) => (h.calls.push({ sql, p }), h.rows)),
}))

import { encodeCursor, decodeCursor, listActivity, saveEvents, setCursor, purgeActivity } from '@controller/lib/team-access/activity/store'

const row = (n: number) => ({ id: `00000000-0000-0000-0000-00000000000${n}`, user_id: 'u', user_email: 'a@x.test', user_name: null, system: 'aws', occurred_at: new Date(Date.UTC(2026, 10, 1, 0, 0, n)), actor: 'a', action: 'x', target: null, summary: 's', source_ip: null })
const last = () => h.calls[h.calls.length - 1]

beforeEach(() => {
  h.calls = []
  h.rows = []
  h.rowCount = 0
})

describe('activity store', () => {
  it('round-trips the cursor and rejects junk', () => {
    const c = encodeCursor('2026-11-01T00:00:00.000Z', 'id1')
    expect(decodeCursor(c)).toEqual(['2026-11-01T00:00:00.000Z', 'id1'])
    expect(() => decodeCursor('nope')).toThrow(/Invalid cursor/)
  })

  it('caps the limit at 100, defaults to 50, and sends the filters as parameters', async () => {
    await listActivity({ limit: 5000 })
    expect(last().p.at(-1)).toBe(101)
    await listActivity({})
    expect(last().p.at(-1)).toBe(51)
    await listActivity({ system: 'github', userId: 'u1', from: '2026-11-01T00:00:00.000Z', to: '2026-11-30T00:00:00.000Z', limit: 10 })
    expect(last().p).toEqual(['github', 'u1', '2026-11-01T00:00:00.000Z', '2026-11-30T00:00:00.000Z', 11])
    expect(last().sql).toContain('e.system = $1')
    expect(last().sql).toContain('e.user_id = $2')
    expect(last().sql).toContain('ORDER BY e.occurred_at DESC, e.id DESC')
  })

  it('pages with a keyset cursor and a next cursor only when more rows exist', async () => {
    h.rows = [row(3), row(2), row(1)]
    const r = await listActivity({ limit: 2 })
    expect(r.events).toHaveLength(2)
    expect(decodeCursor(r.nextCursor!)).toEqual(['2026-11-01T00:00:02.000Z', row(2).id])
    await listActivity({ limit: 2, cursor: r.nextCursor! })
    expect(last().sql).toContain('(e.occurred_at, e.id) < ($1::timestamptz, $2::uuid)')
    expect(last().p.slice(0, 2)).toEqual(['2026-11-01T00:00:02.000Z', row(2).id])
    h.rows = [row(1)]
    expect((await listActivity({ limit: 2 })).nextCursor).toBeNull()
  })

  it('saves events in one parameterised insert that ignores duplicates', async () => {
    h.rowCount = 2
    const ev = (n: number) => ({ userId: 'u', system: 'aws' as const, externalId: `aws:${n}`, occurredAt: '2026-11-01T00:00:00.000Z', actor: 'a', action: 'x', target: null, summary: 's', sourceIp: null, details: { n } })
    expect(await saveEvents([ev(1), ev(2)])).toBe(2)
    expect(last().sql).toContain('ON CONFLICT (system, external_id) DO NOTHING')
    expect(last().p).toHaveLength(20)
    expect(last().sql).toContain('$20::jsonb')
  })

  it('trims the stored error and purges by days', async () => {
    await setCursor('aws', 'r', null, 'x'.repeat(900))
    expect(last().p[3]).toHaveLength(500)
    await purgeActivity()
    expect(last().p).toEqual([180])
  })
})
