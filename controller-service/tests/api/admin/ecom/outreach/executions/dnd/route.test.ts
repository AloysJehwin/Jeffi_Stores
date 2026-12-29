import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ standing: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({ ROWS_MAX: 5000 }))
vi.mock('@controller/lib/outreach/workflows/dnd-gate', () => ({ startStanding: m.standing }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/dnd/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const WF = '11111111-1111-4111-8111-111111111111'
const req = (body: unknown) => new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) })
const OUT = { advertises: true, numbers: { '+910000000001': 'unknown', '+910000000002': 'clear' } }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'super_admin', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.standing.mockResolvedValue(OUT)
})

describe('POST /executions/dnd', () => {
  it('says whether the workflow advertises and where each typed number stands, under :read, numbers in the body', async () => {
    const r = await POST(req({ workflowId: WF, phones: ['+910000000001', '+910000000002'] }))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual(OUT)
    expect(m.standing).toHaveBeenCalledWith(WF, ['+910000000001', '+910000000002'])
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('401/403 for the wrong caller, 400 for a bad body', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req({ workflowId: WF, phones: [] }))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(req({ workflowId: WF, phones: [] }))).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    expect((await POST(req({ workflowId: 'nope', phones: [] }))).status).toBe(400)
    expect((await POST(req({ workflowId: WF }))).status).toBe(400)
    expect(m.standing).not.toHaveBeenCalled()
  })

  it('keeps the engine status (unknown workflow) and 500s otherwise', async () => {
    m.standing.mockRejectedValueOnce(Object.assign(new Error('Workflow not found'), { status: 404 }))
    expect((await POST(req({ workflowId: WF, phones: [] }))).status).toBe(404)
    m.standing.mockRejectedValueOnce(new Error('boom'))
    expect((await POST(req({ workflowId: WF, phones: [] }))).status).toBe(500)
  })
})
