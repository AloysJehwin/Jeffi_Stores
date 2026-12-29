import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => {
  class ExecutionInputError extends Error {
    status = 400
    constructor(message: string, public missing?: string[], public rows?: { row: number; missing: string[]; problems?: { field: string; message: string }[]; error?: string }[]) {
      super(message)
    }
  }
  return { list: vi.fn(), create: vi.fn(), ExecutionInputError }
})
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({
  listExecutions: m.list,
  createExecution: m.create,
  ExecutionInputError: m.ExecutionInputError,
  EXECUTION_STATUSES: ['scheduled', 'starting', 'running', 'completed', 'cancelled', 'failed'],
  ROWS_MAX: 5000,
}))
vi.mock('@controller/lib/outreach/dnd-checked', () => ({ DND_EVIDENCE: ['consent', 'checked'] }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const WF = '11111111-1111-4111-8111-111111111111'
const LIST = '22222222-2222-4222-8222-222222222222'
const req = (method: string, body?: unknown, url = 'http://localhost/x') => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const actor = { id: 'a1', label: 'admin:a1' }
const rows = { kind: 'rows', rows: [{ phone: '9876543210', business_name: 'Acme', rating: '4.6' }] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.list.mockResolvedValue([])
  m.create.mockResolvedValue({ id: 'e1' })
})

describe('GET /executions', () => {
  it('lists under :read with the filters', async () => {
    const r = await GET(req('GET', undefined, `http://localhost/x?workflowId=${WF}&status=running&before=2026-12-01&limit=500`))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ executions: [] })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    expect(m.list).toHaveBeenLastCalledWith({ workflowId: WF, status: 'running', before: '2026-12-01', limit: 200 })
  })

  it('refuses a bad workflow id or status, and non-platform admins', async () => {
    expect((await GET(req('GET', undefined, 'http://localhost/x?workflowId=nope'))).status).toBe(400)
    expect((await GET(req('GET', undefined, 'http://localhost/x?status=zzz'))).status).toBe(400)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(req('GET'))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(req('GET'))).status).toBe(403)
  })

  it('500 on an unexpected failure', async () => {
    m.list.mockRejectedValueOnce(new Error('db down'))
    expect((await GET(req('GET'))).status).toBe(500)
  })
})

describe('POST /executions', () => {
  it('gates on :write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req('POST', { workflowId: WF, mode: 'test', source: rows }))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(req('POST', { workflowId: WF, mode: 'test', source: rows }))).status).toBe(403)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('creates a test from rows and a production from a list with a schedule', async () => {
    let r = await POST(req('POST', { workflowId: WF, mode: 'test', source: rows }))
    expect(r.status).toBe(201)
    expect((await r.json()).execution).toEqual({ id: 'e1' })
    expect(m.create).toHaveBeenLastCalledWith({ workflowId: WF, mode: 'test', source: rows }, actor)
    const body = { workflowId: WF, mode: 'production', source: { kind: 'list', listId: LIST, mapping: { phone: 'mobile' } }, schedule: { at: '2026-12-03T10:00:00Z', repeat: 'weekly' } }
    r = await POST(req('POST', body))
    expect(r.status).toBe(201)
    expect(m.create).toHaveBeenLastCalledWith(body, actor)
  })

  it('answers 201 with the execution row itself and under `execution`', async () => {
    const r = await POST(req('POST', { workflowId: WF, mode: 'test', dry: true, draft: true, source: rows }))
    expect(await r.json()).toEqual({ id: 'e1', execution: { id: 'e1' } })
    expect(m.create).toHaveBeenLastCalledWith({ workflowId: WF, mode: 'test', dry: true, draft: true, source: rows }, actor)
  })

  it("passes a person's DND tick per typed number through, and refuses any other evidence", async () => {
    const body = { workflowId: WF, mode: 'production', source: rows, dnd: [{ phone: '+910000000001', evidence: 'consent' }, { phone: '+910000000002', evidence: 'checked' }] }
    expect((await POST(req('POST', body))).status).toBe(201)
    expect(m.create).toHaveBeenLastCalledWith(body, actor)
    m.create.mockClear()
    expect((await POST(req('POST', { ...body, dnd: [{ phone: '+910000000001', evidence: 'imported' }] }))).status).toBe(400)
    expect((await POST(req('POST', { ...body, dnd: [{ evidence: 'consent' }] }))).status).toBe(400)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('400 on a malformed body', async () => {
    expect((await POST(req('POST', {}))).status).toBe(400)
    expect((await POST(req('POST', { workflowId: 'x', mode: 'test', source: rows }))).status).toBe(400)
    expect((await POST(req('POST', { workflowId: WF, mode: 'weekly', source: rows }))).status).toBe(400)
    expect((await POST(req('POST', { workflowId: WF, mode: 'test', source: { kind: 'rows', rows: [] } }))).status).toBe(400)
    expect((await POST(req('POST', { workflowId: WF, mode: 'test', source: rows, schedule: { repeat: 'hourly' } }))).status).toBe(400)
    expect(m.create).not.toHaveBeenCalled()
  })

  it('answers a refusal with the missing fields per row', async () => {
    const bad = [{ row: 1, missing: ['city'], problems: [{ field: 'city', message: 'is required' }] }, { row: 2, missing: [], problems: [], error: '+919876543210 is not a test number' }]
    m.create.mockRejectedValueOnce(new m.ExecutionInputError('Row 2: City is required', ['city'], bad))
    const r = await POST(req('POST', { workflowId: WF, mode: 'test', source: rows }))
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: expect.stringContaining('City'), missing: ['city'], rows: bad })
  })

  it('passes the engine statuses through (not published, not found)', async () => {
    m.create.mockRejectedValueOnce(Object.assign(new Error('Publish the workflow before running it'), { status: 409 }))
    expect((await POST(req('POST', { workflowId: WF, mode: 'test', source: rows }))).status).toBe(409)
    m.create.mockRejectedValueOnce(Object.assign(new Error('Fix the problems in the workflow before testing it'), { status: 409, validation: { ok: false, errors: [{ nodeId: 'a', message: 'x' }], warnings: [] } }))
    const r = await POST(req('POST', { workflowId: WF, mode: 'test', draft: true, source: rows }))
    expect(r.status).toBe(409)
    expect((await r.json()).issues).toMatchObject({ ok: false })
    m.create.mockRejectedValueOnce(new Error('boom'))
    expect((await POST(req('POST', { workflowId: WF, mode: 'test', source: rows }))).status).toBe(500)
  })
})
