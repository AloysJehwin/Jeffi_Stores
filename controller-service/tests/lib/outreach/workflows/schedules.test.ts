import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ pool: { query: vi.fn(), connect: vi.fn() }, startRun: vi.fn(), advance: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: (...a: unknown[]) => h.advance(...a) }))

import { fireDueSchedules, nextFireTime, parseCron, scheduleFromConfig, syncSchedules, type ScheduleSpec } from '@controller/lib/outreach/workflows/schedules'

const IST = 'Asia/Kolkata'
const at = (iso: string) => new Date(iso)
const next = (spec: ScheduleSpec, after: string, tz = IST) => nextFireTime(spec, tz, at(after))?.toISOString()

describe('nextFireTime', () => {
  it('interval: adds the period from the reference time', () => {
    expect(next({ mode: 'interval', every: 15, unit: 'minutes' }, '2026-12-05T10:00:00Z')).toBe('2026-12-05T10:15:00.000Z')
    expect(next({ mode: 'interval', every: 2, unit: 'hours' }, '2026-12-05T10:00:00Z')).toBe('2026-12-05T12:00:00.000Z')
    expect(next({ mode: 'interval', every: 0, unit: 'minutes' }, '2026-12-05T10:00:00Z')).toBeUndefined()
  })

  it('daily at 9:00 India time is 03:30 UTC, today when still ahead and tomorrow once past', () => {
    const spec: ScheduleSpec = { mode: 'daily', time: '09:00' }
    expect(next(spec, '2026-12-05T02:00:00Z')).toBe('2026-12-05T03:30:00.000Z')
    expect(next(spec, '2026-12-05T03:30:00Z')).toBe('2026-12-06T03:30:00.000Z')
    expect(next(spec, '2026-12-05T20:00:00Z')).toBe('2026-12-06T03:30:00.000Z')
  })

  it('daily crosses the local midnight: 20:00 UTC is already the next day in India', () => {
    expect(next({ mode: 'daily', time: '09:00' }, '2026-12-05T20:00:00Z')).toBe('2026-12-06T03:30:00.000Z')
    expect(next({ mode: 'daily', time: '00:15' }, '2026-12-05T20:00:00Z')).toBe('2026-12-06T18:45:00.000Z')
  })

  it('weekly: the next chosen weekday at the time (Mon and Thu)', () => {
    const spec: ScheduleSpec = { mode: 'weekly', time: '18:00', days: [1, 4] }
    // 2026-12-05 is a Saturday: the next Monday is the 7th.
    expect(next(spec, '2026-12-05T00:00:00Z')).toBe('2026-12-07T12:30:00.000Z')
    expect(next(spec, '2026-12-07T12:30:00Z')).toBe('2026-12-10T12:30:00.000Z')
    expect(next({ mode: 'weekly', time: '18:00', days: [] }, '2026-12-05T00:00:00Z')).toBeUndefined()
  })

  it('has no DST in India but follows it in a zone that has it', () => {
    expect(next({ mode: 'daily', time: '09:00' }, '2026-06-01T00:00:00Z')).toBe('2026-06-01T03:30:00.000Z')
    // New York: 09:00 is UTC-5 in winter and UTC-4 in summer.
    expect(next({ mode: 'daily', time: '09:00' }, '2026-01-10T00:00:00Z', 'America/New_York')).toBe('2026-01-10T14:00:00.000Z')
    expect(next({ mode: 'daily', time: '09:00' }, '2026-07-10T00:00:00Z', 'America/New_York')).toBe('2026-07-10T13:00:00.000Z')
  })

  it('cron: weekdays at 09:30, every 15 minutes, day-of-month and either-or day rules', () => {
    expect(next({ mode: 'cron', cron: '30 9 * * 1-5' }, '2026-12-05T00:00:00Z')).toBe('2026-12-07T04:00:00.000Z')
    expect(next({ mode: 'cron', cron: '*/15 * * * *' }, '2026-12-05T10:07:00Z')).toBe('2026-12-05T10:15:00.000Z')
    expect(next({ mode: 'cron', cron: '0 0 1 * *' }, '2026-12-05T10:00:00Z')).toBe('2026-12-31T18:30:00.000Z')
    // 15th of the month or any Monday: both count.
    expect(next({ mode: 'cron', cron: '0 12 15 * 1' }, '2026-12-05T00:00:00Z')).toBe('2026-12-07T06:30:00.000Z')
  })

  it('refuses a bad time, cron or zone', () => {
    expect(next({ mode: 'daily', time: '25:00' }, '2026-12-05T00:00:00Z')).toBeUndefined()
    expect(next({ mode: 'cron', cron: '61 * * * *' }, '2026-12-05T00:00:00Z')).toBeUndefined()
    expect(next({ mode: 'daily', time: '09:00' }, '2026-12-05T00:00:00Z', 'Mars/Base')).toBeUndefined()
  })
})

describe('parseCron', () => {
  it('reads lists, ranges, steps, names and 7 as Sunday', () => {
    expect(parseCron('0,30 8-10 * jan-mar sun')?.months).toEqual([1, 2, 3])
    expect(parseCron('0,30 8-10 * * 7')?.dows).toEqual([0])
    expect(parseCron('*/20 * * * *')?.minutes).toEqual([0, 20, 40])
  })

  it('rejects the wrong field count, out-of-range values and a zero step', () => {
    for (const bad of ['* * * *', '* * * * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '*/0 * * * *', '5-1 * * * *', 'x * * * *', null]) expect(parseCron(bad)).toBeNull()
  })
})

describe('scheduleFromConfig', () => {
  it('defaults to daily in India time and normalises the weekly days', () => {
    expect(scheduleFromConfig({ time: '09:00' })).toEqual({ spec: { mode: 'daily', time: '09:00' }, tz: IST })
    expect(scheduleFromConfig({ mode: 'weekly', time: '08:30', days: ['fri', 'mon', 'mon'] })).toEqual({ spec: { mode: 'weekly', time: '08:30', days: [1, 5] }, tz: IST })
    expect(scheduleFromConfig({ mode: 'interval', every: 3, unit: 'hours', tz: 'UTC' })).toEqual({ spec: { mode: 'interval', every: 3, unit: 'hours' }, tz: 'UTC' })
  })

  it('says what is wrong', () => {
    expect(scheduleFromConfig({ mode: 'interval' })).toHaveProperty('error')
    expect(scheduleFromConfig({ mode: 'cron', cron: 'nope' })).toHaveProperty('error')
    expect(scheduleFromConfig({ mode: 'weekly', time: '09:00' })).toHaveProperty('error')
    expect(scheduleFromConfig({ time: 'late' })).toHaveProperty('error')
    expect(scheduleFromConfig({ time: '09:00', tz: 'Nowhere/Land' })).toHaveProperty('error')
  })
})

describe('syncSchedules', () => {
  beforeEach(() => vi.clearAllMocks())

  it('upserts one row for an active workflow with a schedule trigger and keeps next_at while the spec is unchanged', async () => {
    h.pool.query.mockResolvedValueOnce({ rows: [{ status: 'active', graph: { nodes: [{ id: 't', type: 'trigger.schedule', config: { mode: 'daily', time: '09:00' }, position: { x: 0, y: 0 } }], edges: [] } }] }).mockResolvedValue({ rows: [] })
    expect(await syncSchedules('w1')).toEqual({ active: true })
    const upsert = h.pool.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO workflow_schedules'))!
    expect(String(upsert[0])).toContain('workflow_schedules.next_at')
    expect(upsert[1].slice(0, 2)).toEqual(['w1', 't'])
  })

  it('removes the rows of a paused workflow or one whose trigger is not a schedule', async () => {
    h.pool.query.mockResolvedValueOnce({ rows: [{ status: 'paused', graph: { nodes: [{ id: 't', type: 'trigger.schedule', config: { time: '09:00' }, position: { x: 0, y: 0 } }], edges: [] } }] }).mockResolvedValue({ rows: [] })
    expect(await syncSchedules('w1')).toEqual({ active: false })
    expect(String(h.pool.query.mock.calls[1][0])).toContain('DELETE FROM workflow_schedules')
    h.pool.query.mockReset()
    h.pool.query.mockResolvedValueOnce({ rows: [{ status: 'active', graph: { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] } }] }).mockResolvedValue({ rows: [] })
    expect((await syncSchedules('w1')).active).toBe(false)
  })

  it('reports a schedule it cannot read instead of firing it', async () => {
    h.pool.query.mockResolvedValueOnce({ rows: [{ status: 'active', graph: { nodes: [{ id: 't', type: 'trigger.schedule', config: { mode: 'cron', cron: 'bad' }, position: { x: 0, y: 0 } }], edges: [] } }] }).mockResolvedValue({ rows: [] })
    const r = await syncSchedules('w1')
    expect(r.active).toBe(false)
    expect(r.error).toMatch(/cron/i)
  })
})

describe('fireDueSchedules', () => {
  const NOW = at('2026-12-05T04:00:00Z')
  const row = { workflow_id: 'w1', node_id: 't', spec: { mode: 'daily', time: '09:00' }, tz: IST, next_at: '2026-12-03T03:30:00.000Z' }
  let client: { query: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> }

  beforeEach(() => {
    vi.clearAllMocks()
    client = { query: vi.fn(), release: vi.fn() }
    h.pool.connect.mockResolvedValue(client)
    // advanceRun always returns a promise.
    h.advance.mockResolvedValue(undefined)
  })

  it('after downtime it fires once for the slot it was due and moves to the next future slot', async () => {
    client.query.mockImplementation(async (sql: string) => (sql.includes('SELECT s.workflow_id') ? { rows: client.query.mock.calls.filter(c => String(c[0]).includes('SELECT s.workflow_id')).length === 1 ? [row] : [] } : { rows: [] }))
    h.startRun.mockResolvedValue({ run: { id: 'r1' } })
    const r = await fireDueSchedules(NOW)
    expect(r).toEqual({ fired: 1, skipped: 0, failed: 0 })
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ workflowId: 'w1', subject: { type: 'none', id: null }, source: 'schedule', sourceRef: 'sched:t:2026-12-03T03:30:00.000Z', advance: false }))
    const update = client.query.mock.calls.find(c => String(c[0]).includes('UPDATE workflow_schedules SET last_at'))!
    expect((update[1][3] as Date).toISOString()).toBe('2026-12-06T03:30:00.000Z')
    expect(String(client.query.mock.calls.find(c => String(c[0]).includes('SELECT s.workflow_id'))![0])).toContain('FOR UPDATE OF s SKIP LOCKED')
    expect(h.advance).toHaveBeenCalledWith('r1')
  })

  it('counts a start that was skipped (a retry of the same fire) and still moves the schedule on', async () => {
    client.query.mockImplementation(async (sql: string) => (sql.includes('SELECT s.workflow_id') ? { rows: client.query.mock.calls.filter(c => String(c[0]).includes('SELECT s.workflow_id')).length === 1 ? [row] : [] } : { rows: [] }))
    h.startRun.mockResolvedValue({ skipped: 'duplicate_or_open' })
    expect(await fireDueSchedules(NOW)).toEqual({ fired: 0, skipped: 1, failed: 0 })
    expect(client.query.mock.calls.some(c => String(c[0]).includes('UPDATE workflow_schedules SET last_at'))).toBe(true)
    expect(h.advance).not.toHaveBeenCalled()
  })

  it('does nothing when nothing is due, and rolls back a failure without looping', async () => {
    client.query.mockResolvedValue({ rows: [] })
    expect(await fireDueSchedules(NOW)).toEqual({ fired: 0, skipped: 0, failed: 0 })
    client.query.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    client.query.mockImplementation(async (sql: string) => (sql.includes('SELECT s.workflow_id') ? { rows: [row] } : { rows: [] }))
    h.startRun.mockRejectedValue(new Error('db down'))
    const r = await fireDueSchedules(NOW)
    expect(r.failed).toBe(1)
    expect(client.query.mock.calls.some(c => c[0] === 'ROLLBACK')).toBe(true)
  })
})
