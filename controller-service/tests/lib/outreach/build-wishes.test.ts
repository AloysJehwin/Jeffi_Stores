import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ rows: [] as { kind: string; data: unknown; created_at: string }[], params: [] as unknown[] }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: async (_q: string, p: unknown[]) => ((h.params = p), { rows: h.rows }) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn() }))

import { asWish, newWish, openWishes, wishData } from '@controller/lib/outreach/build/wishes'

const T0 = Date.parse('2026-12-29T10:00:00Z')
const at = (s: number) => new Date(T0 + s * 1000).toISOString()
const asked = (id: string, s: number) => ({ kind: 'change_requested', data: { change_id: id, asked: `wish ${id}` }, created_at: at(s) })
const ev = (kind: string, id: string, s: number, extra: Record<string, unknown> = {}) => ({ kind, data: { change_id: id, asked: `wish ${id}`, ...extra }, created_at: at(s) })

describe('wishes on the call', () => {
  it('lists those not ended, in the order asked, with what is being done, how long it usually takes and how long it waits', async () => {
    h.rows = [asked('a', 0), asked('b', 5), ev('change_started', 'a', 6, { what: 'section', label: 'Our services', seconds: 20 }), asked('c', 8), ev('change_applied', 'a', 20), ev('change_started', 'b', 21, { what: 'photo', label: 'the opening photo', seconds: 15 }), ev('change_failed', 'c', 22, { reason: 'x' }), asked('d', 25)]
    expect(await openWishes('contact-1', 3, T0 + 30_000)).toEqual([
      { id: 'b', asked: 'wish b', what: 'photo', label: 'the opening photo', started: true, usual: 15, waited: 25 },
      { id: 'd', asked: 'wish d', started: false, waited: 5 },
    ])
    expect(h.params).toEqual(['contact-1', ['change_requested', 'change_started', 'change_applied', 'change_failed'], 3])
  })

  it('tells the id and their words when asked; the kind, a few words and the usual seconds when started; how long it took at the end', () => {
    const w = newWish('make it blue', T0)
    expect(wishData('change_requested', w)).toEqual({ change_id: w.id, asked: 'make it blue' })
    const c = asWish(w, 'look', 'the colours')
    expect(wishData('change_started', c)).toEqual({ change_id: w.id, asked: 'make it blue', what: 'look', label: 'the colours', seconds: 3 })
    expect(wishData('change_applied', { ...c, partly: true }, { theme: 'x' }, T0 + 12_000)).toEqual({ change_id: w.id, asked: 'make it blue', what: 'look', label: 'the colours', took: 12, partly: true, theme: 'x' })
    expect(wishData('change_started', asWish(w, 'text', 'the texts on the page', 60))).toMatchObject({ seconds: 60 })
  })
})
