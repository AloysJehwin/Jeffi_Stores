import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ bell: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  minutesOf: (v: unknown, f: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : f),
  stopNote: (c: any) => (c.contact?.opted_out_at ? 'They asked not to be contacted again. ' : ''),
}))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: (...a: unknown[]) => h.bell(...a) }))

import { humanTask } from '@controller/lib/outreach/workflows/nodes/human-task'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const ctx = (config: Record<string, unknown>, nodes: Record<string, unknown> = {}) =>
  ({ config, now: NOW, contact: { id: 'c1' }, workflow: { id: 'w1' }, run: { id: 'r1', context: { vars: {}, nodes, trigger: { data: {} } } }, node: { id: 'task' } }) as any
const event = (data: Record<string, unknown>, at?: string) => ({ kind: 'approval.decided' as const, subjectType: 'contact' as const, subjectId: 'c1', data, ...(at ? { at } : {}) })
const pending = { status: 'pending', task: true, title: 'Call Ravi', details: 'Parcel late', assignee: 'Support' }

beforeEach(() => vi.clearAllMocks())

describe('human.task', () => {
  it('rings the bell and parks the run on this node’s decision event, marked as a task', async () => {
    const r = await humanTask.execute(ctx({ title: 'Call Ravi', details: 'Parcel late', assignee: 'Support', timeoutMinutes: 120 }))
    expect(r).toEqual({
      kind: 'wait',
      wait: { event: 'approval.decided', match: { runId: 'r1', nodeId: 'task' }, timeoutAt: '2026-12-02T08:00:00.000Z' },
      output: pending,
    })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ type: 'workflow_task', title: 'Task for Support: Call Ravi', message: 'Parcel late', link: '/workflows/runs/r1', entityType: 'workflow_run', entityId: 'r1:task' }))
  })

  it('says first when they asked to be left alone', async () => {
    const c = ctx({ title: 'Call Ravi', details: 'Parcel late' })
    c.contact.opted_out_at = NOW.toISOString()
    expect(await humanTask.execute(c)).toMatchObject({ output: { details: 'They asked not to be contacted again. Parcel late' } })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ message: 'They asked not to be contacted again. Parcel late' }))
  })

  it('works without an assignee or details, and times out after two days by default', async () => {
    const r: any = await humanTask.execute(ctx({ title: 'Check stock' }))
    expect(r.output).toEqual({ status: 'pending', task: true, title: 'Check stock', details: '', assignee: '' })
    expect(r.wait.timeoutAt).toBe('2026-12-04T06:00:00.000Z')
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ title: 'Task: Check stock', message: null }))
  })

  it('parks on a run with no subject: the task never reads the contact', async () => {
    const c = ctx({ title: 'Check stock' })
    c.contact = { id: '', phone: '' }
    c.run.subject_id = null
    expect(await humanTask.execute(c)).toMatchObject({ kind: 'wait', output: { status: 'pending', title: 'Check stock' } })
    expect(h.bell).toHaveBeenCalledWith(expect.objectContaining({ link: '/workflows/runs/r1' }))
  })

  it('still parks when the bell fails', async () => {
    h.bell.mockRejectedValueOnce(new Error('db'))
    expect(await humanTask.execute(ctx({ title: 'x' }))).toMatchObject({ kind: 'wait' })
  })

  it('fails without a title', async () => {
    expect(await humanTask.execute(ctx({ title: '  ' }))).toEqual({ kind: 'fail', error: 'no_title' })
    expect(h.bell).not.toHaveBeenCalled()
  })

  it('"done" finishes it, with who and the note', async () => {
    const r = await humanTask.resume!(ctx({}, { task: pending }), event({ decision: 'done', by: 'admin:a1', note: ' called, sorted ' }, '2026-12-02T07:00:00.000Z'))
    expect(r).toEqual({ port: 'done', output: { ...pending, status: 'done', doneBy: 'admin:a1', note: 'called, sorted', doneAt: '2026-12-02T07:00:00.000Z' } })
  })

  it('a task is not approved or rejected: those change nothing', async () => {
    expect(await humanTask.resume!(ctx({}, { task: pending }), event({ decision: 'approve', by: 'admin:a1' }))).toEqual({ keepWaiting: true })
    expect(await humanTask.resume!(ctx({}, { task: pending }), event({ decision: 'reject', by: 'admin:a1' }))).toEqual({ keepWaiting: true })
    expect(await humanTask.resume!(ctx({}, { task: pending }), event({}))).toEqual({ keepWaiting: true })
  })

  it('time running out takes the timeout exit and keeps what it had', async () => {
    expect(await humanTask.resume!(ctx({}, { task: pending }), 'timeout')).toEqual({ port: 'timeout', output: { ...pending, status: 'timeout', timedOut: true } })
  })

  it('a note that is blank is none', async () => {
    const r: any = await humanTask.resume!(ctx({}, { task: pending }), event({ decision: 'done', note: '  ' }))
    expect(r.output).toMatchObject({ note: null, doneBy: 'staff' })
  })
})
