import { beforeEach, describe, expect, it, vi } from 'vitest'

// The id a created event carries: the same id twice is the same event, so a step that runs again books nothing twice.
const h = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({}) }))
vi.mock('@controller/lib/outreach/workflows/nodes/google-client', async orig => ({
  ...(await orig<typeof import('@controller/lib/outreach/workflows/nodes/google-client')>()),
  googleNode: (_label: string, _scopes: unknown, run: (g: unknown, ctx: unknown) => unknown) => ({ execute: (ctx: unknown) => run({ status: 200, call: (...a: unknown[]) => h.call(...a) }, ctx) }),
}))

import { calendarCreate } from '@controller/lib/outreach/workflows/nodes/calendar'

const NOW = new Date('2026-12-02T06:00:00.000Z')
/** The id of the event the step makes. `item` is its place in the list the step works through; an agent's tool has none. */
async function idOf(o: { start?: string; checkFree?: boolean; item?: number; steps?: number } = {}): Promise<string> {
  h.call.mockClear()
  await calendarCreate.execute({
    config: { title: 'Visit', start: o.start ?? '2026-12-03T10:00', checkFree: o.checkFree },
    now: NOW, run: { id: 'r1', steps: o.steps ?? 3 }, node: { id: 'n' }, ...(o.item === undefined ? {} : { item: o.item }),
  } as any)
  return h.call.mock.calls.find(c => String(c[1]).includes('/events'))![2].id
}

beforeEach(() => h.call.mockResolvedValue({}))

describe('calendar: the event a step makes', () => {
  it('is its own for every item of a list, two at the same time included, and the same when the step runs again', async () => {
    for (const checkFree of [false, true]) {
      const first = await idOf({ checkFree, item: 0 })
      expect(await idOf({ checkFree, item: 1 }), String(checkFree)).not.toBe(first)
      expect(await idOf({ checkFree, item: 0 }), String(checkFree)).toBe(first)
    }
  })

  it('booked by an agent is told apart by its start: another time is another event, the same time is not', async () => {
    const ten = await idOf({ checkFree: true })
    expect(await idOf({ checkFree: true, steps: 9 })).toBe(ten)
    expect(await idOf({ checkFree: true, start: '2026-12-03T17:00' })).not.toBe(ten)
  })
})
