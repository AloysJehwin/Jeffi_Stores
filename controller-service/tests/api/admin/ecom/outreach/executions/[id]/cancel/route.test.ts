import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ cancel: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({ cancelExecution: m.cancel }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/[id]/cancel/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = () => new NextRequest('http://localhost/x', { method: 'POST' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.cancel.mockResolvedValue({ id: ID, status: 'cancelled' })
})

describe('POST /executions/[id]/cancel', () => {
  it('cancels under :write and returns the execution', async () => {
    const r = await POST(req(), ctx())
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ execution: { id: ID, status: 'cancelled' } })
    expect(m.cancel).toHaveBeenCalledWith(ID, { id: 'a1', label: 'admin:a1' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('401/403, 400 on a malformed id, 409 when already over, 500 on failure', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req(), ctx())).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(req(), ctx())).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    expect((await POST(req(), ctx('nope'))).status).toBe(400)
    m.cancel.mockResolvedValueOnce(null)
    expect((await POST(req(), ctx())).status).toBe(409)
    m.cancel.mockRejectedValueOnce(new Error('boom'))
    expect((await POST(req(), ctx())).status).toBe(500)
  })
})
