import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ getRun: vi.fn(), listRuns: vi.fn(), logs: vi.fn(), wf: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ getRun: m.getRun, listRuns: m.listRuns }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ listRunLogs: m.logs }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: m.wf }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/sample/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const W = '11111111-1111-4111-8111-111111111111'
const R = '22222222-2222-4222-8222-222222222222'
const get = (qs = '', id = W) => GET(new NextRequest(`http://localhost/x${qs}`), { params: Promise.resolve({ id }) })

const step = (node_id: string, over: Record<string, unknown> = {}) => ({ id: node_id, node_id, node_type: 'http.request', status: 'ok', port: 'ok', attempt: 1, seq: 1, started_at: 'a', finished_at: 'b', error: null, output: { ok: true }, input: { secret: 1 }, ...over })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.query.mockResolvedValue({ rows: [{ id: R }] })
  m.wf.mockResolvedValue({ draft_graph: { nodes: [{ id: 'keep' }, { id: 'bad' }], edges: [] } })
  m.logs.mockResolvedValue([{ id: '1', kind: 'http', node_id: 'bad', seq: 1, level: 'error', message: 'POST x → 500', data: { method: 'POST', url: 'https://x/a', status: 500, request: { headers: { authorization: 'Bearer abc123456789' } } } }])
  m.getRun.mockResolvedValue({
    run: { id: R, workflow_id: W, status: 'completed', source: 'manual', started_at: '2026-12-01T10:00:00Z', is_test: true, error: null, context: { trigger: { kind: 'manual', data: { a: 1 } }, vars: { v: 1 }, nodes: { keep: { ok: true }, gone: { x: 1 } } } },
    steps: [step('keep'), step('gone'), step('bad', { status: 'error', error: 'http_500' })],
    contact: { id: 'c1', name: 'Asha', phone: '+91******10' },
  })
})

describe('GET /api/admin/ecom/outreach/workflows/[id]/sample', () => {
  it('gates on read for the platform admin', async () => {
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await get()).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
  })

  it('rejects a bad workflow or run id', async () => {
    expect((await get('', 'nope')).status).toBe(400)
    expect((await get('?runId=nope')).status).toBe(400)
  })

  it('lists the last 20 runs', async () => {
    m.listRuns.mockResolvedValue([{ id: R, status: 'completed', source: 'manual', started_at: 's', is_test: true, extra: 1 }])
    const body = await (await get('?list=1')).json()
    expect(m.listRuns).toHaveBeenCalledWith(W, { limit: 20 })
    expect(body).toEqual({ runs: [{ id: R, status: 'completed', source: 'manual', startedAt: 's', test: true }] })
  })

  it('defaults to the latest test run and trims to the graph', async () => {
    const body = await (await get()).json()
    expect(String(m.query.mock.calls[0][0])).toContain('is_test DESC')
    expect(m.getRun).toHaveBeenCalledWith(R)
    expect(body.run).toMatchObject({ id: R, status: 'completed', source: 'manual', startedAt: '2026-12-01T10:00:00Z' })
    expect(Object.keys(body.context.nodes)).toEqual(['keep'])
    expect(body.context.trigger.data).toEqual({ a: 1 })
    expect(body.steps.map((s: any) => s.node_id)).toEqual(['keep', 'bad'])
    expect(body.steps[0].input).toBeUndefined()
  })

  it('adds the failed request of an erroring step, redacted', async () => {
    const body = await (await get(`?runId=${R}`)).json()
    const bad = body.steps.find((s: any) => s.node_id === 'bad')
    expect(bad.http[0].data.url).toBe('https://x/a')
    expect(JSON.stringify(bad.http)).not.toContain('abc123456789')
  })

  it('answers empty when the workflow has no runs, and 404 for another workflow’s run', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    expect(await (await get()).json()).toEqual({ run: null, context: null, contact: null, steps: [] })
    m.getRun.mockResolvedValueOnce({ run: { id: R, workflow_id: 'other', context: { nodes: {} } }, steps: [] })
    expect((await get(`?runId=${R}`)).status).toBe(404)
    m.getRun.mockResolvedValueOnce(null)
    expect((await get(`?runId=${R}`)).status).toBe(404)
  })

  it('replaces outputs past the 1 MB budget with a truncated marker', async () => {
    const big = 'x'.repeat(700_000)
    m.getRun.mockResolvedValueOnce({
      run: { id: R, workflow_id: W, status: 'completed', source: 'm', started_at: 's', is_test: false, context: { trigger: { kind: 'manual', data: {} }, vars: {}, nodes: { keep: { big }, bad: { big } } } },
      steps: [],
    })
    const body = await (await get(`?runId=${R}`)).json()
    expect(body.context.nodes.keep.big).toHaveLength(700_000)
    expect(body.context.nodes.bad).toMatchObject({ truncated: true })
  })
})
