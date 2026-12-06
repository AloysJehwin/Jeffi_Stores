import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), advance: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/engine/drive', () => ({ advanceRun: h.advance }))
vi.mock('@controller/lib/outreach/workflows/engine/events', () => ({ resumeFor: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ logRunEvent: vi.fn() }))

import { advanceDueRuns, listRowInput, mapLimit, oldestOverdueSeconds } from '@controller/lib/outreach/workflows/engine/cron'

const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `r${from + i}`, workflow_id: 'w', wait: null }))

beforeEach(() => vi.resetAllMocks())

describe('mapLimit', () => {
  it('never runs more than the limit at once and stops taking items on stop()', async () => {
    let live = 0
    let peak = 0
    await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5, async () => {
      peak = Math.max(peak, ++live)
      await new Promise(r => setTimeout(r, 1))
      live--
    })
    expect(peak).toBe(5)
    let taken = 0
    await mapLimit([1, 2, 3, 4], 1, async () => void taken++, () => taken >= 2)
    expect(taken).toBe(2)
  })
})

describe('advanceDueRuns', () => {
  it('pages through batches, excluding runs already seen, until none is due', async () => {
    h.query.mockResolvedValueOnce({ rows: rows(50) }).mockResolvedValueOnce({ rows: rows(10, 50) })
    h.advance.mockResolvedValue({ status: 'waiting' })
    const r = await advanceDueRuns(new Date(), {})
    expect(r).toMatchObject({ claimed: 60, advanced: 60, failed: 0 })
    expect(h.query.mock.calls[1][1][2]).toHaveLength(50)
  })

  it('stops taking work when stop() turns true', async () => {
    h.query.mockResolvedValue({ rows: rows(50) })
    h.advance.mockResolvedValue({ status: 'waiting' })
    let n = 0
    const r = await advanceDueRuns(new Date(), { stop: () => n++ > 3 })
    expect(r.advanced).toBeLessThan(50)
  })

  it('counts a run that threw as failed and one it could not lease as claimed but not advanced', async () => {
    h.query.mockResolvedValueOnce({ rows: rows(3) })
    h.advance.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(null).mockResolvedValueOnce({ status: 'completed' })
    expect(await advanceDueRuns(new Date(), {})).toMatchObject({ claimed: 3, advanced: 1, failed: 1 })
  })

  it('two concurrent calls never advance one run twice (the lease decides)', async () => {
    const all = rows(40)
    h.query.mockImplementation(async (_sql: string, p: unknown[]) => ({ rows: (p[2] as string[]).length ? [] : all }))
    const leased = new Set<string>()
    const advanced: string[] = []
    h.advance.mockImplementation(async (id: string) => {
      if (leased.has(id)) return null
      leased.add(id)
      await new Promise(r => setTimeout(r, 1))
      advanced.push(id)
      return { status: 'completed' }
    })
    const [a, b] = await Promise.all([advanceDueRuns(new Date(), {}), advanceDueRuns(new Date(), {})])
    expect(advanced).toHaveLength(40)
    expect(new Set(advanced).size).toBe(40)
    expect(a.advanced + b.advanced).toBe(40)
  })

  it('takes test runs only when testOnly is set (the local tick)', async () => {
    h.query.mockResolvedValue({ rows: [] })
    await advanceDueRuns(new Date(), {})
    await advanceDueRuns(new Date(), { testOnly: true })
    expect(h.query.mock.calls[0][0]).not.toContain('is_test')
    expect(h.query.mock.calls[1][0]).toContain('AND is_test')
  })
})

describe('oldestOverdueSeconds', () => {
  it('rounds the lag and treats no overdue run as 0', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ lag: '125.4' }] }).mockResolvedValueOnce({ rows: [{ lag: null }] })
    expect(await oldestOverdueSeconds()).toBe(125)
    expect(await oldestOverdueSeconds()).toBe(0)
  })
})

describe('listRowInput', () => {
  const row = { id: 'c1', phone: '+919876543210', business_name: 'Sharma Sweets', owner_name: null, city: 'Madurai', language: '', extra: { rating: 4.5 } }
  it('is the columns and extra, without blanks, by default', () => {
    expect(listRowInput(row, undefined)).toEqual({ rating: 4.5, phone: '+919876543210', business_name: 'Sharma Sweets', city: 'Madurai' })
  })
  it('maps input names to columns and keeps the rest', () => {
    expect(listRowInput(row, { shop: 'business_name', stars: 'rating', gone: 'nope', bad: 5 })).toEqual({ rating: 4.5, phone: '+919876543210', business_name: 'Sharma Sweets', city: 'Madurai', shop: 'Sharma Sweets', stars: 4.5 })
  })
})
