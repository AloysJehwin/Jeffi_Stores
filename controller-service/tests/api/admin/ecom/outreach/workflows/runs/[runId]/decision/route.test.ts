import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ getRun: vi.fn(), emit: vi.fn(), record: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ getRun: m.getRun }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitWorkflowEvent: m.emit }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: m.record }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/decision/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const RUN = '11111111-1111-4111-8111-111111111111'
const ctx = (runId = RUN) => ({ params: Promise.resolve({ runId }) })
const post = (body: unknown, runId = RUN) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(runId))
const waiting = { run: { id: RUN, status: 'waiting', subject_type: 'contact', subject_id: 'c1', wait: { event: 'approval.decided', nodeId: 'ok', match: {}, timeoutAt: null } } }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.getRun.mockResolvedValue(waiting)
  m.emit.mockResolvedValue({ resumed: 1 })
  m.record.mockResolvedValue(undefined)
})

describe('POST /workflows/runs/[runId]/decision', () => {
  it('gates on the write scope for the platform admin', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ nodeId: 'ok', decision: 'approve' })).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await post({ nodeId: 'ok', decision: 'approve' })).status).toBe(403)
    await post({ nodeId: 'ok', decision: 'approve' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    expect(m.emit).toHaveBeenCalledTimes(1)
  })

  it('emits the decision event for the run’s contact, with who decided and the note', async () => {
    const res = await post({ nodeId: 'ok', decision: 'reject', note: ' not covered ' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, decision: 'reject' })
    expect(m.emit).toHaveBeenCalledWith({ kind: 'approval.decided', subjectType: 'contact', subjectId: 'c1', data: { runId: RUN, nodeId: 'ok', decision: 'reject', note: 'not covered', by: 'admin:a1' }, dedupeKey: `approval:${RUN}:ok::admin:a1:reject` })
    expect(m.record).toHaveBeenCalledWith('c1', 'workflow_approval', { actor: 'admin:a1', data: { runId: RUN, nodeId: 'ok', decision: 'reject' } })
  })

  it('a decision without a note sends null', async () => {
    await post({ nodeId: 'ok', decision: 'approve' })
    expect(m.emit.mock.calls[0][0].data).toMatchObject({ decision: 'approve', note: null })
  })

  it('two people who approve are two decisions; a second click by the same person is none', async () => {
    await post({ nodeId: 'ok', decision: 'approve' })
    vi.mocked(requireAdminScope).mockResolvedValueOnce({ adminId: 'b2', role: 'administrator', scopes: [] } as any)
    await post({ nodeId: 'ok', decision: 'approve' })
    expect(m.emit.mock.calls.map(c => c[0].dedupeKey)).toEqual([`approval:${RUN}:ok::admin:a1:approve`, `approval:${RUN}:ok::admin:b2:approve`])
    m.getRun.mockResolvedValueOnce({ run: { ...waiting.run, context: { nodes: { ok: { status: 'pending', approvalsNeeded: 2, approvals: [{ by: 'admin:a1' }] } } } } })
    const again = await post({ nodeId: 'ok', decision: 'approve' })
    expect([again.status, await again.json()]).toEqual([200, { ok: true, decision: 'approve' }])
    expect(m.emit).toHaveBeenCalledTimes(2)
  })

  it('a decision on a run about nobody is sent as such', async () => {
    m.getRun.mockResolvedValueOnce({ run: { ...waiting.run, subject_type: 'none', subject_id: null } })
    expect((await post({ nodeId: 'ok', decision: 'approve' })).status).toBe(200)
    expect(m.emit.mock.calls[0][0]).toMatchObject({ subjectType: 'none', subjectId: null })
  })

  it('refuses a bad run id, a bad body, and an unknown run', async () => {
    expect((await post({ nodeId: 'ok', decision: 'approve' }, 'nope')).status).toBe(400)
    expect((await post({ nodeId: 'ok', decision: 'maybe' })).status).toBe(400)
    expect((await post({ decision: 'approve' })).status).toBe(400)
    expect((await post({ nodeId: 'ok', decision: 'approve', note: 'x'.repeat(501) })).status).toBe(400)
    expect((await post('not json')).status).toBe(400)
    m.getRun.mockResolvedValueOnce(null)
    expect((await post({ nodeId: 'ok', decision: 'approve' })).status).toBe(404)
    expect(m.emit).not.toHaveBeenCalled()
  })

  it('refuses with 409 when the run is not waiting on that approval', async () => {
    const msg = 'This run is not waiting for that approval'
    for (const run of [
      { ...waiting.run, status: 'completed' },
      { ...waiting.run, wait: null },
      { ...waiting.run, wait: { ...waiting.run.wait, event: 'whatsapp.reply' } },
      { ...waiting.run, wait: { ...waiting.run.wait, nodeId: 'other' } },
    ]) {
      m.getRun.mockResolvedValueOnce({ run })
      const res = await post({ nodeId: 'ok', decision: 'approve' })
      expect(res.status).toBe(409)
      expect((await res.json()).error).toBe(msg)
    }
    expect(m.emit).not.toHaveBeenCalled()
  })

  it('409 when the event reached nobody (the run moved on meanwhile)', async () => {
    m.emit.mockResolvedValueOnce({ resumed: 0 })
    const res = await post({ nodeId: 'ok', decision: 'approve' })
    expect(res.status).toBe(409)
    expect(m.record).not.toHaveBeenCalled()
  })

  it('answers 500 when the lookup fails', async () => {
    m.getRun.mockRejectedValueOnce(new Error('db down'))
    const res = await post({ nodeId: 'ok', decision: 'approve' })
    expect(res.status).toBe(500)
  })

  describe('a task (Assign a task node)', () => {
    const task = { run: { ...waiting.run, context: { nodes: { ok: { status: 'pending', task: true, title: 'Call Ravi' } } } } }

    it('is marked done with the done decision, with who and the note', async () => {
      m.getRun.mockResolvedValueOnce(task)
      const res = await post({ nodeId: 'ok', decision: 'done', note: ' called ' })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, decision: 'done' })
      expect(m.emit).toHaveBeenCalledWith({ kind: 'approval.decided', subjectType: 'contact', subjectId: 'c1', data: { runId: RUN, nodeId: 'ok', decision: 'done', note: 'called', by: 'admin:a1' }, dedupeKey: `approval:${RUN}:ok::admin:a1:done` })
      expect(m.record).toHaveBeenCalledWith('c1', 'workflow_approval', { actor: 'admin:a1', data: { runId: RUN, nodeId: 'ok', decision: 'done' } })
    })

    it('is not approved or rejected', async () => {
      for (const decision of ['approve', 'reject']) {
        m.getRun.mockResolvedValueOnce(task)
        const res = await post({ nodeId: 'ok', decision })
        expect(res.status).toBe(409)
        expect((await res.json()).error).toBe('A task is marked done, not approved or rejected')
      }
      expect(m.emit).not.toHaveBeenCalled()
    })

    it('done does not apply to an approval', async () => {
      const res = await post({ nodeId: 'ok', decision: 'done' })
      expect(res.status).toBe(409)
      expect((await res.json()).error).toBe('Only a task can be marked done')
      expect(m.emit).not.toHaveBeenCalled()
    })

    it('still needs the run to be waiting on that node', async () => {
      m.getRun.mockResolvedValueOnce({ run: { ...task.run, wait: { ...waiting.run.wait, nodeId: 'other' } } })
      expect((await post({ nodeId: 'ok', decision: 'done' })).status).toBe(409)
      expect(m.emit).not.toHaveBeenCalled()
    })
  })
})
