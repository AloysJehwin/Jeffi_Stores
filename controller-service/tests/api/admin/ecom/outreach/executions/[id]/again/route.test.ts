import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => {
  class ExecutionInputError extends Error {
    constructor(message: string, public missing?: string[], public rows?: unknown[]) {
      super(message)
    }
  }
  return { again: vi.fn(), ExecutionInputError }
})
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/executions', () => ({ againExecution: m.again, ExecutionInputError: m.ExecutionInputError }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/executions/[id]/again/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = () => new NextRequest('http://localhost/x', { method: 'POST' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.again.mockResolvedValue({ id: 'new', status: 'scheduled' })
})

describe('POST /executions/[id]/again', () => {
  it('starts it again under :write and returns 201 { execution }', async () => {
    const r = await POST(req(), ctx())
    expect(r.status).toBe(201)
    expect(await r.json()).toEqual({ execution: { id: 'new', status: 'scheduled' } })
    expect(m.again).toHaveBeenCalledWith(ID, { id: 'a1', label: 'admin:a1' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('400 with the rows that no longer pass', async () => {
    const rows = [{ row: 0, missing: [], error: 'Invalid phone number' }]
    m.again.mockRejectedValueOnce(new m.ExecutionInputError('Row 1: Invalid phone number', [], rows))
    const r = await POST(req(), ctx())
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'Row 1: Invalid phone number', missing: [], rows })
  })

  it('404 when not found, 400 on a malformed id, guard refusals, 500 on failure', async () => {
    m.again.mockRejectedValueOnce(Object.assign(new Error('Execution not found'), { status: 404 }))
    expect((await POST(req(), ctx())).status).toBe(404)
    expect((await POST(req(), ctx('nope'))).status).toBe(400)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req(), ctx())).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await POST(req(), ctx())).status).toBe(403)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    m.again.mockRejectedValueOnce(new Error('boom'))
    expect((await POST(req(), ctx())).status).toBe(500)
  })
})
