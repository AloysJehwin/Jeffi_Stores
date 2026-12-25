import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ startRun: vi.fn(), contract: vi.fn(), query: vi.fn(async (..._a: unknown[]) => ({ rows: [] as unknown[] })) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  errText: (e: any) => String(e?.message || 'error'),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
}))

vi.mock('@controller/lib/outreach/workflows/nodes/callable', async () => {
  const real = await vi.importActual<typeof import('@controller/lib/outreach/workflows/nodes/callable')>('@controller/lib/outreach/workflows/nodes/callable')
  return { ...real, childContract: (...a: unknown[]) => h.contract(...a) }
})

import { flowForEachRun } from '@controller/lib/outreach/workflows/nodes/fanout'
import { flowSplit, flowStop, flowSubworkflow, flowWaitUntil, splitSide } from '@controller/lib/outreach/workflows/nodes/flow'
import { formatWhen, nextTimeOfDay, parseWhen } from '@controller/lib/outreach/workflows/nodes/time'

const NOW = new Date('2026-12-02T06:00:00.000Z') // 11:30 IST
const ctx = (config: Record<string, unknown>, over: Record<string, unknown> = {}) =>
  ({
    config,
    now: NOW,
    run: { id: 'r1', steps: 3, source: 'manual', subject_type: 'contact', subject_id: 'c1', context: { trigger: { data: { order: 'JS-1' } }, vars: {}, nodes: { n: { runId: 'child' } } } },
    node: { id: 'n' },
    workflow: { id: 'w1' },
    contact: { id: 'c1' },
    ...over,
  }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.contract.mockResolvedValue(null)
})

describe('flow.split', () => {
  it('puts the same contact on the same side every time', () => {
    const first = splitSide('test', 'contact-1', 50)
    for (let i = 0; i < 5; i++) expect(splitSide('test', 'contact-1', 50)).toBe(first)
  })

  it('0 percent is always b and 100 always a', () => {
    for (let i = 0; i < 50; i++) {
      expect(splitSide('s', `c${i}`, 0)).toBe('b')
      expect(splitSide('s', `c${i}`, 100)).toBe('a')
    }
  })

  it('splits close to the percentage, and differently under another test name', () => {
    let a = 0
    let moved = 0
    for (let i = 0; i < 2000; i++) {
      const x = splitSide('one', `c${i}`, 30)
      if (x === 'a') a++
      if (x !== splitSide('two', `c${i}`, 30)) moved++
    }
    expect(a / 2000).toBeGreaterThan(0.26)
    expect(a / 2000).toBeLessThan(0.34)
    expect(moved).toBeGreaterThan(0)
  })

  it('a run with no subject spreads by its run id, not one fixed side', async () => {
    const sides = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const r: any = await flowSplit.execute(ctx({ percent: 50 }, { run: { id: `run-${i}`, subject_type: 'none', subject_id: null, context: { trigger: { data: {} }, vars: {}, nodes: {} } }, contact: { id: '' } }))
      sides.add(r.port)
    }
    expect(sides).toEqual(new Set(['a', 'b']))
  })

  it('exits by the side and records it; a bad percent means 50', async () => {
    const r: any = await flowSplit.execute(ctx({ percent: 100 }))
    expect(r).toEqual({ kind: 'next', port: 'a', output: { side: 'a', percent: 100 } })
    expect(((await flowSplit.execute(ctx({ percent: 0 }))) as any).port).toBe('b')
    expect(((await flowSplit.execute(ctx({ percent: 'x' }))) as any).output.percent).toBe(50)
    expect(((await flowSplit.execute(ctx({ percent: 400 }))) as any).output.percent).toBe(100)
  })
})

describe('flow.wait_until', () => {
  it('waits for the next time of day in IST: later today, or tomorrow when it has passed', async () => {
    expect(await flowWaitUntil.execute(ctx({ mode: 'time_of_day', time: '18:30' }))).toEqual({ kind: 'delay', until: '2026-12-02T13:00:00.000Z' })
    expect(await flowWaitUntil.execute(ctx({ mode: 'time_of_day', time: '09:00' }))).toEqual({ kind: 'delay', until: '2026-12-03T03:30:00.000Z' })
    expect(await flowWaitUntil.execute(ctx({ mode: 'time_of_day', time: '11:30' }))).toEqual({ kind: 'delay', until: '2026-12-03T06:00:00.000Z' })
  })

  it('waits for a date: a zone-less one is India time', async () => {
    expect(await flowWaitUntil.execute(ctx({ mode: 'date', date: '2026-12-25T10:00' }))).toEqual({ kind: 'delay', until: '2026-12-25T04:30:00.000Z' })
    expect(await flowWaitUntil.execute(ctx({ mode: 'date', date: '2026-12-25T10:00:00Z' }))).toEqual({ kind: 'delay', until: '2026-12-25T10:00:00.000Z' })
  })

  it('fails on an unreadable time or date', async () => {
    expect(await flowWaitUntil.execute(ctx({ mode: 'time_of_day', time: '25:00' }))).toEqual({ kind: 'fail', error: 'invalid_time' })
    expect(await flowWaitUntil.execute(ctx({ mode: 'date', date: 'soon' }))).toEqual({ kind: 'fail', error: 'invalid_date' })
    expect(await flowWaitUntil.execute(ctx({ mode: 'date', date: '' }))).toEqual({ kind: 'fail', error: 'invalid_date' })
  })
})

describe('time helpers', () => {
  it('parseWhen reads ISO, IST-naive, date-only, and unix times', () => {
    expect(parseWhen('2026-12-02')?.toISOString()).toBe('2026-12-01T18:30:00.000Z')
    expect(parseWhen('2026-12-02 10:15')?.toISOString()).toBe('2026-12-02T04:45:00.000Z')
    expect(parseWhen('1796191200')?.toISOString()).toBe('2026-12-02T06:00:00.000Z')
    expect(parseWhen('1796191200000')?.toISOString()).toBe('2026-12-02T06:00:00.000Z')
    expect(parseWhen('')).toBeNull()
    expect(parseWhen('not a date')).toBeNull()
    expect(nextTimeOfDay(NOW, '7:05')?.toISOString()).toBe('2026-12-03T01:35:00.000Z')
    expect(nextTimeOfDay(NOW, 'noon')).toBeNull()
  })

  it('formats in IST', () => {
    expect(formatWhen(NOW, 'iso')).toBe('2026-12-02T06:00:00.000Z')
    expect(formatWhen(NOW, 'epoch')).toBe('1796191200')
    expect(formatWhen(NOW, 'date_ist')).toMatch(/2 Dec 2026/)
    expect(formatWhen(NOW, 'time_ist')).toMatch(/11:30/)
    expect(formatWhen(NOW, 'datetime_ist')).toMatch(/11:30/)
  })
})

describe('flow.stop', () => {
  it('fails the run with the reason', async () => {
    expect(await flowStop.execute(ctx({ reason: 'No consent on file' }))).toEqual({ kind: 'fail', error: 'No consent on file' })
    expect(await flowStop.execute(ctx({ reason: '' }))).toEqual({ kind: 'fail', error: 'stopped' })
  })
})

describe('flow.subworkflow', () => {
  it('starts the other workflow for the run subject, without advancing, and waits for it', async () => {
    h.startRun.mockResolvedValue({ run: { id: 'child-1' } })
    const r = await flowSubworkflow.execute(ctx({ workflowId: 'w2', wait: true, timeoutMinutes: 30 }))
    expect(h.startRun).toHaveBeenCalledWith({
      workflowId: 'w2',
      subject: { type: 'contact', id: 'c1' },
      source: 'manual',
      sourceRef: 'sub:r1:n:3',
      triggerData: { order: 'JS-1', parentRunId: 'r1', _depth: 1 },
      advance: false,
      dry: false,
    })
    expect(r).toEqual({ kind: 'wait', wait: { event: 'workflow.finished', match: { runId: 'child-1' }, timeoutAt: '2026-12-02T06:30:00.000Z' }, output: { runId: 'child-1' } })
  })

  it('a test run starts a test run', async () => {
    h.startRun.mockResolvedValue({ run: { id: 'child-1' } })
    await flowSubworkflow.execute(ctx({ workflowId: 'w2' }, { run: { id: 'r1', steps: 1, source: 'test', subject_id: 'c1', context: { trigger: { data: {} }, vars: {}, nodes: {} } } }))
    expect(h.startRun.mock.calls[0][0].source).toBe('test')
  })

  it('without waiting it exits completed as soon as the run is started', async () => {
    h.startRun.mockResolvedValue({ run: { id: 'child-1' } })
    expect(await flowSubworkflow.execute(ctx({ workflowId: 'w2', wait: false }))).toEqual({ kind: 'next', port: 'completed', output: { runId: 'child-1', started: true } })
  })

  it('exits failed when it cannot start: no workflow, itself, too deep, skipped, or an error', async () => {
    expect(await flowSubworkflow.execute(ctx({ workflowId: '' }))).toMatchObject({ port: 'failed', output: { error: 'no_workflow' } })
    expect(await flowSubworkflow.execute(ctx({ workflowId: 'w1' }))).toMatchObject({ port: 'failed', output: { error: 'same_workflow' } })
    const deep = { run: { id: 'r1', steps: 1, source: 'manual', subject_id: 'c1', context: { trigger: { data: { _depth: 3 } }, vars: {}, nodes: {} } } }
    expect(await flowSubworkflow.execute(ctx({ workflowId: 'w2' }, deep))).toMatchObject({ port: 'failed', output: { error: 'too_deep' } })
    h.startRun.mockResolvedValueOnce({ skipped: 'not_active' })
    expect(await flowSubworkflow.execute(ctx({ workflowId: 'w2' }))).toMatchObject({ port: 'failed', output: { error: 'not_active' } })
    h.startRun.mockRejectedValueOnce(new Error('db down'))
    expect(await flowSubworkflow.execute(ctx({ workflowId: 'w2' }))).toMatchObject({ port: 'failed', output: { error: 'db down' } })
    expect(h.startRun).toHaveBeenCalledTimes(2)
  })

  it('resumes by the child’s status, or fails on timeout', async () => {
    const ev = (status: string) => ({ kind: 'workflow.finished' as const, subjectType: 'contact' as const, subjectId: 'c1', data: { runId: 'child', status, outcome: 'done' } })
    expect(await flowSubworkflow.resume!(ctx({}), ev('completed'))).toEqual({ port: 'completed', output: { runId: 'child', status: 'completed', outcome: 'done', result: null } })
    expect(await flowSubworkflow.resume!(ctx({}), ev('failed'))).toMatchObject({ port: 'failed' })
    expect(await flowSubworkflow.resume!(ctx({}), ev('cancelled'))).toMatchObject({ port: 'failed' })
    expect(await flowSubworkflow.resume!(ctx({}), 'timeout')).toEqual({ port: 'failed', output: { runId: 'child', timedOut: true } })
  })
})

describe('flow.subworkflow with a callable child (WP2.4)', () => {
  const contract = { inputs: [{ name: 'phone_text', type: 'text', required: true }, { name: 'attempts', type: 'number' }, { name: 'urgent', type: 'boolean' }, { name: 'extra', type: 'json' }] }

  it('hands the child exactly its declared inputs, typed, and not this run’s trigger data', async () => {
    h.contract.mockResolvedValue(contract)
    h.startRun.mockResolvedValue({ run: { id: 'child-1' } })
    await flowSubworkflow.execute(ctx({ workflowId: 'w2', inputs: { phone_text: 'hello', attempts: '3', urgent: 'yes', extra: '{"a":1}', stray: 'x' } }))
    // Keys outside the schema ride along (accept-all); this run's trigger data does not.
    expect(h.startRun.mock.calls[0][0].triggerData).toEqual({ phone_text: 'hello', attempts: 3, urgent: true, extra: { a: 1 }, stray: 'x', parentRunId: 'r1', _depth: 1 })
  })

  it('fails before starting when a required input is missing or one does not fit its type', async () => {
    h.contract.mockResolvedValue(contract)
    expect(await flowSubworkflow.execute(ctx({ workflowId: 'w2', inputs: { attempts: '1' } }))).toMatchObject({ port: 'failed', output: { error: expect.stringMatching(/^missing or invalid inputs: .*phone_text/) } })
    expect(await flowSubworkflow.execute(ctx({ workflowId: 'w2', inputs: { phone_text: 'a', attempts: 'many' } }))).toMatchObject({ port: 'failed', output: { error: expect.stringMatching(/^missing or invalid inputs: .*attempts/) } })
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('starts the child with no subject when asked, or when this run has none', async () => {
    h.startRun.mockResolvedValue({ run: { id: 'child-1' } })
    await flowSubworkflow.execute(ctx({ workflowId: 'w2', subject: 'none' }))
    expect(h.startRun.mock.calls[0][0].subject).toEqual({ type: 'none' })
    await flowSubworkflow.execute(ctx({ workflowId: 'w2' }, { run: { id: 'r1', steps: 1, source: 'manual', subject_type: 'none', subject_id: null, context: { trigger: { data: {} }, vars: {}, nodes: {} } }, contact: { id: '' } }))
    expect(h.startRun.mock.calls[1][0].subject).toEqual({ type: 'none' })
  })

  it('puts the child’s returned value in its output when it finishes', async () => {
    const done = { kind: 'workflow.finished' as const, subjectType: 'contact' as const, subjectId: 'c1', data: { runId: 'child', status: 'completed', outcome: 'returned', result: { channel: 'sms' } } }
    expect(await flowSubworkflow.resume!(ctx({}), done)).toEqual({ port: 'completed', output: { runId: 'child', status: 'completed', outcome: 'returned', result: { channel: 'sms' } } })
  })
})

describe('flow.for_each_run', () => {
  const items = [{ phone: '9000000001', name: 'Asha', business_name: 'Sweet House', city: 'Pune' }, { name: 'No phone' }, { contact: { mobile: '9000000003' } }]

  it('starts a child per item: the item phone is the subject, the item is the trigger data', async () => {
    h.startRun.mockResolvedValue({ run: { id: 'child' } })
    const r: any = await flowForEachRun.execute(ctx({ items, workflowId: 'w2' }, { run: { id: 'r1', steps: 1, source: 'manual', is_test: false, is_dry: false, subject_id: 'c1', context: { trigger: { data: {} }, vars: {}, nodes: {} } } }))
    expect(h.startRun).toHaveBeenCalledTimes(3)
    expect(h.startRun.mock.calls[0][0]).toMatchObject({
      workflowId: 'w2',
      subject: { type: 'phone', phone: '9000000001', display: { name: 'Asha', business_name: 'Sweet House' } },
      source: 'manual',
      isTest: false,
      dry: false,
      sourceRef: 'each:r1:n:0',
      parentRunId: 'r1',
      advance: false,
      triggerData: { phone: '9000000001', name: 'Asha', city: 'Pune', index: 0, parentRunId: 'r1', _depth: 1 },
    })
    expect(h.startRun.mock.calls[1][0].subject).toEqual({ type: 'none' })
    expect(r).toMatchObject({ port: 'out', output: { total: 3, started: 3, skipped: 0 } })
  })

  it('reads the phone from the configured field, and inherits test and dry from the parent', async () => {
    h.startRun.mockResolvedValue({ run: { id: 'child' } })
    await flowForEachRun.execute(ctx({ items, workflowId: 'w2', phoneField: 'contact.mobile' }, { run: { id: 'r1', steps: 1, source: 'test', is_test: true, is_dry: true, subject_id: null, context: { trigger: { data: {} }, vars: {}, nodes: {} } } }))
    const third = h.startRun.mock.calls[2][0]
    expect(third.subject).toMatchObject({ type: 'phone', phone: '9000000003' })
    expect(third).toMatchObject({ source: 'test', isTest: true, dry: true })
    expect(h.startRun.mock.calls[0][0].subject).toEqual({ type: 'none' })
  })

  it('in a workflow built from blank, each item and each pass has children of its own, and keeps them when it goes on', async () => {
    h.startRun.mockResolvedValue({ run: { id: 'child' } })
    const run = (steps: number, nodes = {}) => ({ id: 'r1', steps, source: 'manual', is_test: false, is_dry: false, subject_id: 'c1', context: { trigger: { data: {} }, vars: {}, nodes } })
    const config = { items: ['a'], workflowId: 'w2', wait: true }
    const second: any = await flowForEachRun.execute(ctx(config, { item: 1, run: run(3) }))
    await flowForEachRun.execute(ctx(config, { item: 0, run: run(3) }))
    await flowForEachRun.execute(ctx(config, { item: 0, run: run(7) }))
    expect(h.startRun.mock.calls.map(([c]) => c.sourceRef)).toEqual(['each:r1:n#3.1:0', 'each:r1:n#3:0', 'each:r1:n#7:0'])
    h.query.mockClear()
    await flowForEachRun.resume!(ctx(config, { item: 1, run: run(4, { n: second.output }) }), 'timeout')
    expect(h.query.mock.calls.map(([, p]) => p)).toContainEqual(['r1', 'each:r1:n#3.1:'])
  })

  it('takes the error exit for a workflow that cannot start, and for itself', async () => {
    h.startRun.mockResolvedValueOnce({ skipped: 'not_published' })
    expect(await flowForEachRun.execute(ctx({ items, workflowId: 'w2' }))).toMatchObject({ port: 'error', output: { error: 'not_published' } })
    expect(await flowForEachRun.execute(ctx({ items, workflowId: 'w1' }))).toMatchObject({ port: 'error', output: { error: 'same_workflow' } })
  })
})
