import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ listRuns: vi.fn(), required: vi.fn(), forContacts: vi.fn(), forList: vi.fn(), getRun: vi.fn(), cancel: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({
  listRuns: m.listRuns, requiredRunInputs: m.required, startRunsForContacts: m.forContacts, startRunsForList: m.forList, getRun: m.getRun, cancelRun: m.cancel,
}))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/runs/route'
import { GET as INPUTS } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/runs/inputs/route'
import { GET as RUN, DELETE as CANCEL } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const RUN_ID = '22222222-2222-4222-8222-222222222222'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const rctx = (runId = RUN_ID) => ({ params: Promise.resolve({ runId }) })
const req = (method: string, body?: unknown, url = 'http://localhost/x') => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const actor = { id: 'a1', label: 'admin:a1' }
const FIELDS = [
  { path: 'phone', label: 'Phone', required: true, source: 'contact' },
  { path: 'contact.business_name', label: 'Business name', required: true, source: 'contact' },
  { path: 'contact.city', label: 'City', required: false, source: 'contact' },
  { path: 'trigger.data.order_id', label: 'Order', required: true, source: 'trigger' },
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.required.mockResolvedValue({ fields: FIELDS })
  m.listRuns.mockResolvedValue([])
})

describe('GET /workflows/[id]/runs and /runs/inputs', () => {
  it('lists with the status filter and refuses an unknown one', async () => {
    expect((await GET(req('GET'), ctx())).status).toBe(200)
    await GET(req('GET', undefined, 'http://localhost/x?status=failed&before=2026-01-01'), ctx())
    expect(m.listRuns).toHaveBeenLastCalledWith(ID, expect.objectContaining({ status: 'failed', before: '2026-01-01' }))
    expect((await GET(req('GET', undefined, 'http://localhost/x?status=zzz'), ctx())).status).toBe(400)
    expect((await GET(req('GET'), ctx('nope'))).status).toBe(400)
  })

  it('returns the fields a real run carries', async () => {
    const r = await INPUTS(req('GET'), ctx())
    expect(await r.json()).toEqual({ fields: FIELDS })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })
})

describe('POST /workflows/[id]/runs', () => {
  it('gates on :write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req('POST', { listId: RUN_ID }), ctx())).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(req('POST', { listId: RUN_ID }), ctx())).status).toBe(403)
    expect(m.forList).not.toHaveBeenCalled()
  })

  it('wants exactly one of contactIds or listId', async () => {
    expect((await POST(req('POST', {}), ctx())).status).toBe(400)
    expect((await POST(req('POST', { contactIds: [RUN_ID], listId: RUN_ID }), ctx())).status).toBe(400)
    expect((await POST(req('POST', { contactIds: ['x'] }), ctx())).status).toBe(400)
  })

  it('starts runs for contacts and for a list', async () => {
    m.forContacts.mockResolvedValue({ started: 1 })
    m.forList.mockResolvedValue({ started: 5 })
    expect((await POST(req('POST', { contactIds: [RUN_ID] }), ctx())).status).toBe(201)
    expect(m.forContacts).toHaveBeenCalledWith(ID, [RUN_ID], actor)
    expect((await POST(req('POST', { listId: RUN_ID }), ctx())).status).toBe(201)
    expect(m.forList).toHaveBeenCalledWith(ID, RUN_ID, actor)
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
})
