import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ rows: [] as { kind: string; data: unknown; created_at: string }[], params: [] as unknown[] }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: async (_q: string, p: unknown[]) => ((h.params = p), { rows: h.rows }) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn() }))

import { newWish, openWishes, wishData } from '@controller/lib/outreach/build/wishes'

const T0 = Date.parse('2026-12-29T10:00:00Z')
const at = (s: number) => new Date(T0 + s * 1000).toISOString()
const ev = (kind: string, id: string, s: number, extra: Record<string, unknown> = {}) => ({ kind, data: { change_id: id, what: `wish ${id}`, label: 'site', seconds: 0, ...extra }, created_at: at(s) })

describe('wishes on the call', () => {
  it('lists those not ended, in the order asked, with the part being changed and how long each waits', async () => {
    h.rows = [ev('change_requested', 'a', 0), ev('change_requested', 'b', 5), ev('change_started', 'a', 6, { label: 'Our services' }), ev('change_requested', 'c', 8), ev('change_applied', 'a', 20), ev('change_started', 'b', 21, { label: 'page' }), ev('change_failed', 'c', 22), ev('change_requested', 'd', 25)]
    expect(await openWishes('contact-1', 3, T0 + 30_000)).toEqual([
      { id: 'b', what: 'wish b', label: 'page', started: true, seconds: 25 },
      { id: 'd', what: 'wish d', label: 'site', started: false, seconds: 5 },
    ])
    expect(h.params).toEqual(['contact-1', ['change_requested', 'change_started', 'change_applied', 'change_failed'], 3])
  })

  it('gives every event the id, their words, the part and the seconds since it was asked', () => {
    const w = newWish('make it blue', T0)
    expect(wishData({ ...w, label: 'colours', partly: true }, { theme: 'x' }, T0 + 12_000)).toEqual({ change_id: w.id, what: 'make it blue', label: 'colours', seconds: 12, partly: true, theme: 'x' })
  })
})
