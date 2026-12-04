import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ testStep: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/dry-run', () => ({ testStep: m.testStep }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/nodes/[nodeId]/test/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const WF = '11111111-1111-4111-8111-111111111111'
const RUN = '22222222-2222-4222-8222-222222222222'
const ctx = (id = WF, nodeId = 'n1') => ({ params: Promise.resolve({ id, nodeId }) })
const post = (body: unknown, id = WF, nodeId = 'n1') => POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id, nodeId))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.testStep.mockResolvedValue({ ok: true, port: 'ok', output: { dry: true }, logs: [] })
})

describe('POST /workflows/[id]/nodes/[nodeId]/test', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({})).status).toBe(401)
    expect(m.testStep).not.toHaveBeenCalled()
    await post({})
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('runs the node against the picked run and answers { port, output, logs }', async () => {
    const res = await post({ runId: RUN })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ port: 'ok', output: { dry: true }, logs: [] })
    expect(m.testStep).toHaveBeenCalledWith({ workflowId: WF, nodeId: 'n1', runId: RUN, input: undefined, scope: undefined })
  })

  it('takes an edited scope, and works with an empty body', async () => {
    await post({ scope: { trigger: { text: 'hi' }, vars: {}, nodes: {} } })
    expect(m.testStep).toHaveBeenLastCalledWith({ workflowId: WF, nodeId: 'n1', runId: null, input: undefined, scope: { trigger: { text: 'hi' }, vars: {}, nodes: {} } })
    expect((await post('')).status).toBe(200)
  })

  it('passes the typed input row on, with no run', async () => {
    await post({ input: { phone: '9000000012', business_name: 'Sri Ganesh Sweets' } })
    expect(m.testStep).toHaveBeenLastCalledWith({ workflowId: WF, nodeId: 'n1', runId: null, input: { phone: '9000000012', business_name: 'Sri Ganesh Sweets' }, scope: undefined })
  })

  it('passes a can-not-test-alone answer through', async () => {
    m.testStep.mockResolvedValueOnce({ ok: true, port: null, output: {}, logs: [], unavailable: "Can't test this node alone" })
    expect(await (await post({})).json()).toMatchObject({ port: null, unavailable: "Can't test this node alone" })
  })

  it('refuses a bad id, a bad run id and a bad scope; maps not-found', async () => {
    expect((await post({}, 'nope')).status).toBe(400)
    expect((await post({ runId: 'nope' })).status).toBe(400)
    expect((await post({ scope: { vars: 'x' } })).status).toBe(400)
    expect((await post({ input: 'x' })).status).toBe(400)
    m.testStep.mockResolvedValueOnce({ ok: false, status: 404, error: 'Node not found in the draft' })
    const res = await post({})
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Node not found in the draft' })
  })
})
