import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ getRun: vi.fn(), advance: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ getRun: m.getRun }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: m.advance }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/simulate/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const RUN = '11111111-1111-4111-8111-111111111111'
const ctx = (runId = RUN) => ({ params: Promise.resolve({ runId }) })
const get = (runId = RUN) => GET(new NextRequest('http://localhost/x'), ctx(runId))
const post = (body: unknown, runId = RUN) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(runId))
const found = (over: Record<string, unknown> = {}) => ({
  run: { id: RUN, is_dry: true, status: 'waiting', wait: { event: 'whatsapp.reply', nodeId: 'n', match: {}, timeoutAt: null }, ...over },
  workflow: { graph: { nodes: [{ id: 'n', type: 'whatsapp.buttons', config: { body: 'Q', buttons: ['Yes', 'No'] }, position: { x: 0, y: 0 } }], edges: [] } },
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.getRun.mockResolvedValue(found())
  m.advance.mockResolvedValue({ status: 'completed' })
})

describe('GET /workflows/runs/[runId]/simulate', () => {
  it('lists the exits of the node a dry run waits at', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ nodeId: 'n', nodeType: 'whatsapp.buttons', event: 'whatsapp.reply', ports: ['Yes', 'No', 'timeout'] })
  })

  it('refuses a run that is not dry, not waiting, or unknown', async () => {
    m.getRun.mockResolvedValueOnce(found({ is_dry: false }))
    expect((await get()).status).toBe(409)
    m.getRun.mockResolvedValueOnce(found({ status: 'completed', wait: null }))
    expect((await get()).status).toBe(409)
    m.getRun.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(404)
    expect((await get('nope')).status).toBe(400)
  })
})

describe('POST /workflows/runs/[runId]/simulate', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ nodeId: 'n', port: 'Yes' })).status).toBe(401)
    expect(m.advance).not.toHaveBeenCalled()
    await post({ nodeId: 'n', port: 'Yes' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('resumes the waiting node by the chosen exit through advanceRun, with the payload as output', async () => {
    const res = await post({ nodeId: 'n', port: 'Yes', payload: { text: 'yes please' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, status: 'completed' })
    expect(m.advance).toHaveBeenCalledWith(RUN, { port: 'Yes', output: { simulated: true, button: 'Yes', text: 'yes please' } }, 'n')
  })

  it('refuses another node, an exit the node does not have, a bad body, and a busy run', async () => {
    expect((await post({ nodeId: 'other', port: 'Yes' })).status).toBe(409)
    expect((await post({ nodeId: 'n', port: 'Maybe' })).status).toBe(400)
    expect((await post({ port: 'Yes' })).status).toBe(400)
    expect((await post({ nodeId: 'n', port: 'Yes', payload: 'x' })).status).toBe(400)
    m.advance.mockResolvedValueOnce(null)
    expect((await post({ nodeId: 'n', port: 'Yes' })).status).toBe(409)
    expect(m.advance).toHaveBeenCalledTimes(1)
  })
})
