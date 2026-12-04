import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ inputs: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({ executionInputs: m.inputs }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/inputs/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const WF = '11111111-1111-4111-8111-111111111111'
const req = (url = `http://localhost/x?workflowId=${WF}`) => new NextRequest(url)
const OUT = { inputs: [{ name: 'phone', type: 'phone', required: true }], subject: 'phone', sample: [{ phone: '9876543210' }] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.inputs.mockResolvedValue(OUT)
})

describe('GET /executions/inputs', () => {
  it('returns the trigger inputs, the subject and the sample, under :read', async () => {
    const r = await GET(req())
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual(OUT)
    expect(m.inputs).toHaveBeenCalledWith(WF, false)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('draft=1 reads the draft', async () => {
    await GET(req(`http://localhost/x?workflowId=${WF}&draft=1`))
    expect(m.inputs).toHaveBeenLastCalledWith(WF, true)
  })

  it('401/403 for the wrong caller, 400 without a workflow id', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(req())).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(req())).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    expect((await GET(req('http://localhost/x'))).status).toBe(400)
    expect((await GET(req('http://localhost/x?workflowId=nope'))).status).toBe(400)
  })

  it('keeps the engine status (unknown workflow) and 500s otherwise', async () => {
    m.inputs.mockRejectedValueOnce(Object.assign(new Error('Workflow not found'), { status: 404 }))
    expect((await GET(req())).status).toBe(404)
    m.inputs.mockRejectedValueOnce(new Error('boom'))
    expect((await GET(req())).status).toBe(500)
  })
})
