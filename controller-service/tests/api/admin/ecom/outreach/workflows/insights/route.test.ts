import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/insights', () => ({ getInsights: m.get }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/insights/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const get = (qs = '') => GET(new NextRequest(`http://localhost/x${qs}`))
const id = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.get.mockResolvedValue({ days: 30, series: [] })
})

describe('GET /workflows/insights', () => {
  it('gates on :read', async () => {
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
  })

  it('passes the workflow and range through', async () => {
    const res = await get(`?workflowId=${id}&days=90`)
    expect(res.status).toBe(200)
    expect((await res.json()).insights).toEqual({ days: 30, series: [] })
    expect(m.get).toHaveBeenCalledWith({ workflowId: id, days: 90 })
    await get()
    expect(m.get).toHaveBeenLastCalledWith({ workflowId: undefined, days: undefined })
  })

  it('refuses a bad range or workflow id', async () => {
    expect((await get('?days=14')).status).toBe(400)
    expect((await get('?workflowId=nope')).status).toBe(400)
  })
})
