// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), event: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: (...a: unknown[]) => h.event(...a) }))

import { DndRefusedError, dndStanding, markDndChecked, onDndList } from '@controller/lib/outreach/dnd-checked'

const NOW = new Date('2026-12-29T06:00:00.000Z')
const actor = { id: 'a1', label: 'admin:a1' }
const sqlOf = (part: string) => h.query.mock.calls.filter(c => String(c[0]).includes(part))

let listed: boolean
let adminName: string | null
beforeEach(() => {
  vi.clearAllMocks()
  listed = false
  adminName = 'Priya Raman'
  h.event.mockResolvedValue(undefined)
  h.query.mockImplementation(async (sql: string) => {
    if (sql.includes("dnd_status = 'dnd' LIMIT 1")) return { rows: listed ? [{ '?column?': 1 }] : [] }
    if (sql.startsWith('UPDATE outreach_contacts')) return { rows: [{ id: 'c1' }, { id: 'c2' }] }
    if (sql.includes('FROM admins')) return { rows: adminName ? [{ name: adminName }] : [] }
    return { rows: [] }
  })
})

describe('onDndList', () => {
  it('a contact on the list needs no look-up; a clear one is on it when another contact of its number is', async () => {
    expect(await onDndList({ phone: '+919000000001', dnd_status: 'dnd' })).toBe(true)
    expect(h.query).not.toHaveBeenCalled()
    expect(await onDndList({ phone: '+919000000001', dnd_status: 'clear' })).toBe(false)
    listed = true
    expect(await onDndList({ phone: '+919000000001', dnd_status: 'clear' })).toBe(true)
    expect(sqlOf("dnd_status = 'dnd' LIMIT 1").at(-1)![1]).toEqual(['+919000000001'])
  })
})

describe('dndStanding', () => {
  it('reads each number once: on the list on any contact wins, clear only when all of them are, a number nobody has is unknown', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ phone: '+919000000001', dnd: false, clear: true }, { phone: '+919000000002', dnd: true, clear: false }] })
    const s = await dndStanding(['9000000001', '+919000000001', '9000000002', '9000000003', 'junk'])
    expect([...s]).toEqual([['+919000000001', 'clear'], ['+919000000002', 'dnd'], ['+919000000003', 'unknown']])
    expect(h.query.mock.calls[0][0]).toContain("bool_and(dnd_status = 'clear')")
    expect(h.query.mock.calls[0][1]).toEqual([['+919000000001', '+919000000002', '+919000000003']])
    h.query.mockClear()
    expect((await dndStanding(['junk'])).size).toBe(0)
    expect(h.query).not.toHaveBeenCalled()
  })
})

describe('markDndChecked', () => {
  it('clears every contact of the number, checked now, and keeps who said so and why on each', async () => {
    expect(await markDndChecked('9000000001', 'checked', actor, NOW)).toEqual(['c1', 'c2'])
    const update = sqlOf('UPDATE outreach_contacts')[0]
    expect(update[0]).toContain("dnd_status = 'clear', dnd_checked_at = $2")
    expect(update[0]).toContain("dnd_status <> 'dnd'")
    expect(update[1]).toEqual(['+919000000001', NOW])
    expect(h.event.mock.calls).toEqual([
      ['c1', 'dnd_checked', { actor: 'admin:a1', data: { evidence: 'checked', by: 'Priya Raman', byId: 'a1' } }],
      ['c2', 'dnd_checked', { actor: 'admin:a1', data: { evidence: 'checked', by: 'Priya Raman', byId: 'a1' } }],
    ])
  })

  it('names the actor by its label when the admin has no name to show', async () => {
    adminName = null
    await markDndChecked('+919000000001', 'consent', actor, NOW)
    expect(h.event.mock.calls[0][2].data).toEqual({ evidence: 'consent', by: 'admin:a1', byId: 'a1' })
    h.event.mockClear()
    await markDndChecked('+919000000001', 'consent', { label: 'api:key1' }, NOW)
    expect(h.event.mock.calls[0][2].data).toEqual({ evidence: 'consent', by: 'api:key1', byId: null })
  })

  it('a number on the list stays refused; so are a bad number and an unknown reason, and nothing is written', async () => {
    listed = true
    await expect(markDndChecked('+919000000001', 'consent', actor, NOW)).rejects.toBeInstanceOf(DndRefusedError)
    await expect(markDndChecked('12345', 'consent', actor, NOW)).rejects.toThrow('Not a valid mobile number')
    await expect(markDndChecked('+919000000001', 'because' as never, actor, NOW)).rejects.toBeInstanceOf(DndRefusedError)
    expect(sqlOf('UPDATE outreach_contacts')).toHaveLength(0)
    expect(h.event).not.toHaveBeenCalled()
  })
})
