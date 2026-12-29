import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), emit: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitWorkflowEvent: (...a: unknown[]) => h.emit(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ errText: (e: any) => String(e?.message || 'error') }))

import { eventEmit, flowBusinessHours, flowDedupe } from '@controller/lib/outreach/workflows/nodes/flow-extra'
import { hhmmToMinutes, nextBusinessTime } from '@controller/lib/outreach/workflows/nodes/hours'

const NOW = new Date('2026-12-02T06:00:00.000Z') // Wednesday 11:30 IST
const ctx = (config: Record<string, unknown>, over: Record<string, unknown> = {}, now = NOW) =>
  ({
    config,
    now,
    run: { id: 'r2', subject_id: 'c1', source: 'manual', context: { vars: {}, nodes: {}, trigger: { data: {} } } },
    node: { id: 'once' },
    workflow: { id: 'w1' },
    contact: { id: 'c1' },
    ...over,
  }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('flow.dedupe', () => {
  it('is first when no earlier run of this contact came through first', async () => {
    const r = await flowDedupe.execute(ctx({ window: 30 }))
    expect(r).toEqual({ kind: 'next', port: 'first', output: { key: 'w1', windowDays: 30, first: true } })
  })

  it('is a repeat when an earlier run came through first inside the window', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ started_at: new Date('2026-11-20T10:00:00.000Z') }] })
    const r: any = await flowDedupe.execute(ctx({ window: 30, key: 'order-7' }))
    expect(r).toMatchObject({ kind: 'next', port: 'repeat', output: { key: 'order-7', first: false, lastAt: '2026-11-20T10:00:00.000Z' } })
  })

  it('reads this workflow, node and contact, the key and the window, not the run itself, and no new table', async () => {
    await flowDedupe.execute(ctx({ window: 7, key: ' k ' }))
    const [sql, params] = h.query.mock.calls[0]
    expect(String(sql)).toMatch(/FROM workflow_steps s JOIN workflow_runs r/)
    expect(String(sql)).toContain("s.port = 'first'")
    expect(String(sql)).toContain('s.run_id <> $5')
    expect(params.slice(0, 6)).toEqual(['w1', 'c1', 'once', 'k', 'r2', false])
    expect(params[6].toISOString()).toBe('2026-11-25T06:00:00.000Z')
  })

  it('counts an earlier run only while it goes on, or when a call, WhatsApp or SMS reached the person as it ran', async () => {
    const id = '00000000-0000-4000-8000-000000000001'
    await flowDedupe.execute(ctx({ window: 30 }, { contact: { id } }))
    const [sql, params] = h.query.mock.calls[0]
    expect(params[7]).toBe(id)
    for (const part of [
      'r.finished_at IS NULL',
      'FROM outreach_calls c WHERE c.workflow_run_id = r.id',
      "FROM outreach_messages m WHERE m.workflow_run_id = r.id AND m.direction = 'out'",
      'c.contact_id = $8 AND c.created_at BETWEEN r.started_at AND r.finished_at',
      "m.contact_id = $8 AND m.direction = 'out' AND m.created_at BETWEEN r.started_at AND r.finished_at",
      "e.contact_id = $8 AND e.kind = 'sms_out'",
    ])
      expect(String(sql)).toContain(part)
    // A run that ended at the dial (not cleared for DND, refused) has no call row: the dialler refuses before it writes one.
    expect(String(sql)).not.toMatch(/r\.outcome/)
  })

  it('a test number always comes through first and is never looked up', async () => {
    const r: any = await flowDedupe.execute(ctx({ window: 30, key: 'k' }, { testRecipient: true }))
    expect(r).toMatchObject({ port: 'first', output: { first: true, testNumber: true } })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('a window of 0 looks at all time, and the key defaults to the workflow', async () => {
    const r: any = await flowDedupe.execute(ctx({ window: 0 }))
    expect(h.query.mock.calls[0][1][6]).toBeNull()
    expect(r.output).toMatchObject({ key: 'w1', windowDays: 0 })
  })

  it('keys a run with no subject on its own run id', async () => {
    await flowDedupe.execute(ctx({ window: 30 }, { run: { id: 'r9', subject_id: null, subject_type: 'none', source: 'manual', context: {} }, contact: { id: '' } }))
    expect(h.query.mock.calls[0][1][1]).toBe('r9')
    expect(h.query.mock.calls[0][1][7]).toBeNull()
  })

  it('counts test runs only against test runs', async () => {
    await flowDedupe.execute(ctx({ window: 30 }, { run: { id: 'r2', subject_id: 'c1', source: 'test', context: {} } }))
    expect(h.query.mock.calls[0][1][5]).toBe(true)
  })

  it('treats a bad window as 30 days', async () => {
    const r: any = await flowDedupe.execute(ctx({ window: 'soon' }))
    expect(r.output.windowDays).toBe(30)
  })

  it('goes out of repeat, never first, when the earlier runs cannot be read', async () => {
    h.query.mockRejectedValueOnce(new Error('db down'))
    expect(await flowDedupe.execute(ctx({ window: 30 }))).toMatchObject({ port: 'repeat', output: { first: false, error: 'db down' } })
  })
})

describe('nextBusinessTime', () => {
  const MON_SAT = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  const at = (iso: string, days = MON_SAT, start = '10:00', end = '19:00') => nextBusinessTime(new Date(iso), days, hhmmToMinutes(start)!, hhmmToMinutes(end)!)?.toISOString() ?? null

  it('is now when inside the hours', () => {
    expect(at('2026-12-02T06:00:00.000Z')).toBe('2026-12-02T06:00:00.000Z')
    expect(at('2026-12-02T04:30:00.000Z')).toBe('2026-12-02T04:30:00.000Z') // opening minute, 10:00 IST
  })

  it('waits for today’s opening before it, and tomorrow’s after closing', () => {
    expect(at('2026-12-02T02:30:00.000Z')).toBe('2026-12-02T04:30:00.000Z') // 08:00 IST
    expect(at('2026-12-02T14:30:00.000Z')).toBe('2026-12-03T04:30:00.000Z') // 20:00 IST
    expect(at('2026-12-02T13:30:00.000Z')).toBe('2026-12-03T04:30:00.000Z') // exactly 19:00 IST is closed
  })

  it('skips days that are not chosen', () => {
    expect(at('2026-12-05T14:30:00.000Z')).toBe('2026-12-07T04:30:00.000Z') // Saturday evening, Sunday off: Monday
    expect(at('2026-12-02T06:00:00.000Z', ['sun'])).toBe('2026-12-06T04:30:00.000Z')
    expect(at('2026-12-02T14:30:00.000Z', ['wed'])).toBe('2026-12-09T04:30:00.000Z') // a week on
  })

  it('reads the weekday in India, not in UTC', () => {
    // 19:00 UTC on Wednesday is 00:30 on Thursday in India.
    expect(at('2026-12-02T19:00:00.000Z', ['thu'])).toBe('2026-12-03T04:30:00.000Z')
    expect(at('2026-12-02T19:00:00.000Z', ['wed'])).toBe('2026-12-09T04:30:00.000Z')
  })

  it('is null for no days or hours that never open', () => {
    expect(at('2026-12-02T06:00:00.000Z', [])).toBeNull()
    expect(at('2026-12-02T06:00:00.000Z', ['someday'])).toBeNull()
    expect(at('2026-12-02T06:00:00.000Z', MON_SAT, '19:00', '10:00')).toBeNull()
    expect(at('2026-12-02T06:00:00.000Z', MON_SAT, '10:00', '10:00')).toBeNull()
  })

  it('reads HH:MM and nothing else', () => {
    expect(hhmmToMinutes('09:30')).toBe(570)
    expect(hhmmToMinutes('9:05')).toBe(545)
    expect(hhmmToMinutes('24:00')).toBeNull()
    expect(hhmmToMinutes('10')).toBeNull()
    expect(hhmmToMinutes(undefined)).toBeNull()
  })
})

describe('flow.business_hours', () => {
  it('passes through inside the hours: a delay that ends now', async () => {
    expect(await flowBusinessHours.execute(ctx({ days: ['mon', 'tue', 'wed'], start: '10:00', end: '19:00' }))).toEqual({ kind: 'delay', until: NOW.toISOString() })
  })

  it('holds until the next opening outside them', async () => {
    const r = await flowBusinessHours.execute(ctx({ days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], start: '10:00', end: '19:00' }, {}, new Date('2026-12-02T14:30:00.000Z')))
    expect(r).toEqual({ kind: 'delay', until: '2026-12-03T04:30:00.000Z' })
  })

  it('uses the defaults for an unset config', async () => {
    expect(await flowBusinessHours.execute(ctx({}))).toEqual({ kind: 'delay', until: NOW.toISOString() })
  })

  it('fails the run for impossible hours or no days', async () => {
    expect(await flowBusinessHours.execute(ctx({ days: ['wed'], start: '19:00', end: '10:00' }))).toEqual({ kind: 'fail', error: 'invalid_hours' })
    expect(await flowBusinessHours.execute(ctx({ days: ['wed'], start: 'x', end: '19:00' }))).toEqual({ kind: 'fail', error: 'invalid_hours' })
    expect(await flowBusinessHours.execute(ctx({ days: [], start: '10:00', end: '19:00' }))).toEqual({ kind: 'fail', error: 'no_business_days' })
  })
})

describe('event.emit', () => {
  it('emits a custom event for the contact with the name, the data and the emitting run', async () => {
    h.emit.mockResolvedValueOnce({ resumed: 1 })
    const r = await eventEmit.execute(ctx({ name: 'helpdesk.closed', data: { reason: 'solved', __proto__x: 1, '': 'x' } }))
    expect(h.emit).toHaveBeenCalledWith({ kind: 'custom', subjectType: 'contact', subjectId: 'c1', data: { reason: 'solved', __proto__x: 1, name: 'helpdesk.closed', fromRunId: 'r2' } })
    expect(r).toEqual({ kind: 'next', port: 'out', output: { name: 'helpdesk.closed', emitted: true, resumed: 1 } })
  })

  it('with no subject it emits a subject-less event that carries the run id', async () => {
    h.emit.mockResolvedValueOnce({ resumed: 0 })
    const none = { run: { id: 'r2', subject_id: null, subject_type: 'none', source: 'manual', context: { vars: {}, nodes: {}, trigger: { data: {} } } }, contact: { id: '' } }
    expect(await eventEmit.execute(ctx({ name: 'batch.done', data: { n: 2 } }, none))).toMatchObject({ port: 'out', output: { name: 'batch.done', emitted: true } })
    expect(h.emit).toHaveBeenCalledWith({ kind: 'custom', subjectType: 'none', subjectId: null, data: { n: 2, name: 'batch.done', fromRunId: 'r2', runId: 'r2' } })
  })

  it('cannot overwrite the name with its data, nor carry prototype keys', async () => {
    h.emit.mockResolvedValueOnce({ resumed: 0 })
    await eventEmit.execute(ctx({ name: 'a', data: { name: 'other', constructor: 'x', prototype: 'y' } }))
    const data = h.emit.mock.calls[0][0].data
    expect(data.name).toBe('a')
    expect(Object.keys(data).sort()).toEqual(['fromRunId', 'name'])
  })

  it('continues even when nobody was waiting or the engine fails', async () => {
    h.emit.mockResolvedValueOnce({ resumed: 0 })
    expect(await eventEmit.execute(ctx({ name: 'x' }))).toMatchObject({ port: 'out', output: { emitted: true, resumed: 0 } })
    h.emit.mockRejectedValueOnce(new Error('boom'))
    expect(await eventEmit.execute(ctx({ name: 'x' }))).toMatchObject({ port: 'out', output: { emitted: false, error: 'boom' } })
  })

  it('refuses a name that is not letters, numbers, dots, dashes and underscores', async () => {
    for (const name of ['', 'has space', 'a/b', 'x'.repeat(61), '{{vars.x}}']) expect(await eventEmit.execute(ctx({ name }))).toEqual({ kind: 'fail', error: 'invalid_event_name' })
    expect(h.emit).not.toHaveBeenCalled()
  })
})
