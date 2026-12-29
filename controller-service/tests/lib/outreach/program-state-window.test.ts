import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), recordEvent: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: h.recordEvent }))

import { getProgramState, updateProgramState, ProgramStateError, WINDOW_MIN } from '@controller/lib/outreach/program-state'

const ROW = { program: 'showcase-offer', enabled: true, daily_cap: 100, concurrency: 2, window_start: '09:30', window_end: '20:30', test_numbers: [], default_skill_id: null, updated_at: '', updated_by: null }
const ACTOR = { id: 'a1', label: 'admin' }
const isUpdate = (sql: unknown) => /^\s*UPDATE/.test(String(sql))

beforeEach(() => {
  h.query.mockReset()
  h.recordEvent.mockReset()
})

describe('calling window from 10:00', () => {
  it('10:00 is the earliest start', () => expect(WINDOW_MIN).toBe('10:00'))

  it('reads a stored 09:30 start as 10:00', async () => {
    h.query.mockResolvedValue({ rows: [ROW] })
    expect((await getProgramState('showcase-offer')).window_start).toBe('10:00')
  })

  it('creates a new program state from 10:00', async () => {
    h.query.mockResolvedValue({ rows: [{ ...ROW, window_start: '10:00' }] })
    await getProgramState('showcase-offer')
    expect(h.query.mock.calls[0][1]).toContain('10:00')
  })

  it('saves a start before 10:00 as 10:00, never refusing it', async () => {
    h.query.mockImplementation(async (sql: string, params: unknown[]) => (isUpdate(sql) ? { rows: [{ ...ROW, window_start: params[1] }] } : { rows: [ROW] }))
    const s = await updateProgramState('showcase-offer', { window_start: '09:30' }, ACTOR)
    const update = h.query.mock.calls.find(c => isUpdate(c[0]))!
    expect(update[1]).toContain('10:00')
    expect(update[1]).not.toContain('09:30')
    expect(s.window_start).toBe('10:00')
  })

  it('still refuses a window ending after 20:30 or one that ends before it starts', async () => {
    h.query.mockResolvedValue({ rows: [ROW] })
    await expect(updateProgramState('showcase-offer', { window_end: '21:00' }, ACTOR)).rejects.toBeInstanceOf(ProgramStateError)
    await expect(updateProgramState('showcase-offer', { window_start: '09:00', window_end: '10:00' }, ACTOR)).rejects.toBeInstanceOf(ProgramStateError)
    expect(h.query.mock.calls.some(c => isUpdate(c[0]))).toBe(false)
  })
})
