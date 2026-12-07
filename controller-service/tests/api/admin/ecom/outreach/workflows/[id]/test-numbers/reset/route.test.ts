import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  get: vi.fn(), reset: vi.fn(),
  EraseRefusedError: class EraseRefusedError extends Error {},
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflow: m.get, WorkflowError: class WorkflowError extends Error {} }))
vi.mock('@controller/lib/outreach/workflows/test-reset', () => ({ resetTestNumber: m.reset }))
vi.mock('@controller/lib/outreach/erase', () => ({ EraseRefusedError: m.EraseRefusedError }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/test-numbers/reset/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const post = (body?: unknown, id = ID) => POST(new NextRequest('http://localhost/x', { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), ctx(id))
const settings = { testNumbers: ['+919876543210'] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.get.mockResolvedValue({ workflow: { id: ID, settings } })
  m.reset.mockResolvedValue({ phone: '+919876543210', contacts: 1 })
})

describe('POST /workflows/[id]/test-numbers/reset', () => {
  it('gates on ecom_outreach:write', async () => {
    await post({ phone: '+919876543210' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ phone: '+919876543210' })).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await post({ phone: '+919876543210' })).status).toBe(403)
    expect(m.reset).toHaveBeenCalledTimes(1)
  })

  it('400 on a bad id or body', async () => {
    expect((await post({ phone: '+1' }, 'nope')).status).toBe(400)
    expect((await post()).status).toBe(400)
    expect((await post({})).status).toBe(400)
    expect((await post({ phone: '' })).status).toBe(400)
    expect((await post({ phone: '1'.repeat(31) })).status).toBe(400)
    expect(m.reset).not.toHaveBeenCalled()
  })

  it('404 when the workflow is missing', async () => {
    m.get.mockResolvedValueOnce(null)
    expect((await post({ phone: '+919876543210' })).status).toBe(404)
    expect(m.reset).not.toHaveBeenCalled()
  })

  it('200 passes the workflow settings and the actor through', async () => {
    const res = await post({ phone: '+919876543210' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result: { phone: '+919876543210', contacts: 1 } })
    expect(m.reset).toHaveBeenCalledWith('+919876543210', settings, expect.anything())
  })

  it('409 when the erase is refused, engine status for a workflow error', async () => {
    m.reset.mockRejectedValueOnce(new m.EraseRefusedError('A call is live'))
    const res = await post({ phone: '+919876543210' })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('A call is live')
    m.reset.mockRejectedValueOnce(Object.assign(new Error('Not a test number'), { status: 400 }))
    expect((await post({ phone: '+919876543210' })).status).toBe(400)
  })
})
