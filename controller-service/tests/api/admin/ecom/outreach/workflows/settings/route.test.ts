import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/retention', () => ({ getGlobalSettings: m.get, updateGlobalSettings: m.update }))

import { GET, PUT } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/settings/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const put = (body: unknown) => PUT(new NextRequest('http://localhost/x', { method: 'PUT', body: JSON.stringify(body) }))
const settings = { retentionDays: 30, alertOnFailure: false }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.get.mockResolvedValue(settings)
  m.update.mockResolvedValue({ ...settings, retentionDays: 14 })
})

describe('GET/PUT /workflows/settings', () => {
  it('gates reads on :read and updates on :write', async () => {
    await GET(new NextRequest('http://localhost/x'))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await put({ retentionDays: 14 })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest('http://localhost/x'))).status).toBe(401)
  })

  it('GET returns the settings; PUT updates and returns them', async () => {
    expect(await (await GET(new NextRequest('http://localhost/x'))).json()).toEqual({ settings })
    const res = await put({ retentionDays: 14 })
    expect(res.status).toBe(200)
    expect((await res.json()).settings.retentionDays).toBe(14)
    expect(m.update).toHaveBeenCalledWith({ retentionDays: 14 }, { id: 'a1', label: 'admin:a1' })
  })

  it('PUT sets or clears the default error workflow', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    expect((await put({ errorWorkflowId: id })).status).toBe(200)
    expect(m.update).toHaveBeenLastCalledWith({ errorWorkflowId: id }, { id: 'a1', label: 'admin:a1' })
    expect((await put({ errorWorkflowId: null })).status).toBe(200)
    expect(m.update).toHaveBeenLastCalledWith({ errorWorkflowId: null }, { id: 'a1', label: 'admin:a1' })
  })

  it('PUT refuses an empty or out-of-range body', async () => {
    expect((await put({})).status).toBe(400)
    expect((await put({ retentionDays: 0 })).status).toBe(400)
    expect((await put({ alertOnFailure: 'yes' })).status).toBe(400)
    expect((await put({ errorWorkflowId: 'not-a-uuid' })).status).toBe(400)
    expect(m.update).not.toHaveBeenCalled()
  })
})
