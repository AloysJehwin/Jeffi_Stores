import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => {
  class ExecutionInputError extends Error {
    status = 400
    constructor(message: string, public missing?: string[], public rows?: unknown[]) {
      super(message)
    }
  }
  return { listRuns: vi.fn(), create: vi.fn(), getRun: vi.fn(), cancel: vi.fn(), cont: vi.fn(), ExecutionInputError }
})
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({
  listRuns: m.listRuns, getRun: m.getRun, cancelRun: m.cancel, continueRun: m.cont,
}))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({ createExecution: m.create, ExecutionInputError: m.ExecutionInputError, ROWS_MAX: 5000 }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/runs/route'
import { GET as RUN, DELETE as CANCEL, POST as CONTINUE } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const RUN_ID = '22222222-2222-4222-8222-222222222222'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const rctx = (runId = RUN_ID) => ({ params: Promise.resolve({ runId }) })
const req = (method: string, body?: unknown, url = 'http://localhost/x') => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const actor = { id: 'a1', label: 'admin:a1' }
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.create.mockResolvedValue({ id: 'e1' })
  m.listRuns.mockResolvedValue([])
})

describe('GET /workflows/[id]/runs', () => {
  it('lists with the status filter and refuses an unknown one', async () => {
    expect((await GET(req('GET'), ctx())).status).toBe(200)
    await GET(req('GET', undefined, 'http://localhost/x?status=failed&before=2026-01-01'), ctx())
    expect(m.listRuns).toHaveBeenLastCalledWith(ID, expect.objectContaining({ status: 'failed', before: '2026-01-01' }))
    expect((await GET(req('GET', undefined, 'http://localhost/x?status=zzz'), ctx())).status).toBe(400)
    expect((await GET(req('GET'), ctx('nope'))).status).toBe(400)
  })
})

describe('POST /workflows/[id]/runs', () => {
  const rows = [{ phone: '9876543210', business_name: 'Acme' }]

  it('gates on :write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req('POST', { rows }), ctx())).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(req('POST', { rows }), ctx())).status).toBe(403)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('wants rows, and a workflow id', async () => {
    expect((await POST(req('POST', {}), ctx())).status).toBe(400)
    expect((await POST(req('POST', { rows: [] }), ctx())).status).toBe(400)
    expect((await POST(req('POST', { contactIds: [RUN_ID] }), ctx())).status).toBe(400)
    expect((await POST(req('POST', { rows }), ctx('nope'))).status).toBe(400)
  })

  it('is an alias of a production execution of typed rows', async () => {
    const r = await POST(req('POST', { rows }), ctx())
    expect(r.status).toBe(201)
    expect(await r.json()).toEqual({ id: 'e1', execution: { id: 'e1' } })
    expect(m.create).toHaveBeenCalledWith({ workflowId: ID, mode: 'production', source: { kind: 'rows', rows } }, actor)
  })

  it('answers an input refusal with 400 and the rows', async () => {
    m.create.mockRejectedValueOnce(new m.ExecutionInputError('Row 1: Phone is required', ['phone'], [{ row: 0 }]))
    const r = await POST(req('POST', { rows }), ctx())
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'Row 1: Phone is required', missing: ['phone'], rows: [{ row: 0 }] })
    m.create.mockRejectedValueOnce(new Error('boom'))
    expect((await POST(req('POST', { rows }), ctx())).status).toBe(500)
  })
})

describe('GET/DELETE /workflows/runs/[runId]', () => {
  it('reads a run, 404 when missing, 400 on a bad id', async () => {
    m.getRun.mockResolvedValueOnce({ run: { id: RUN_ID }, steps: [], subject: { type: 'contact', id: 'c1', label: 'Acme' } })
    expect((await RUN(req('GET'), rctx())).status).toBe(200)
    m.getRun.mockResolvedValueOnce(null)
    expect((await RUN(req('GET'), rctx())).status).toBe(404)
    expect((await RUN(req('GET'), rctx('nope'))).status).toBe(400)
  })

  it('cancels under :write', async () => {
    expect((await CANCEL(req('DELETE'), rctx())).status).toBe(200)
    expect(m.cancel).toHaveBeenCalledWith(RUN_ID, actor)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('continues a held run now under :write, 409 when it is not held, 400 without the action', async () => {
    m.cont.mockResolvedValueOnce({ status: 'waiting' })
    const ok = await CONTINUE(req('POST', { action: 'continue' }), rctx())
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ status: 'waiting' })
    expect(m.cont).toHaveBeenCalledWith(RUN_ID, actor)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    m.cont.mockResolvedValueOnce(null)
    expect((await CONTINUE(req('POST', { action: 'continue' }), rctx())).status).toBe(409)
    expect((await CONTINUE(req('POST', {}), rctx())).status).toBe(400)
    expect((await CONTINUE(req('POST', { action: 'continue' }), rctx('nope'))).status).toBe(400)
    expect(m.cont).toHaveBeenCalledTimes(2)
  })
})
