import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ top: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ topFailures: m.top, FAILURE_PERIODS: { '24h': 1, '7d': 7, '30d': 30 } }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/top-failures/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const get = (qs = '') => GET(new NextRequest(`http://localhost/x${qs}`))
const WF = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.top.mockResolvedValue({ since: '2026-12-03T00:00:00.000Z', groups: [] })
})

describe('GET /workflows/runs/top-failures', () => {
  it('gates on the read scope', async () => {
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('defaults to 24 hours and passes the period and workflow', async () => {
    expect(await (await get()).json()).toEqual({ since: '2026-12-03T00:00:00.000Z', groups: [] })
    expect(m.top).toHaveBeenLastCalledWith('24h', { workflowId: undefined })
    await get(`?period=30d&workflowId=${WF}`)
    expect(m.top).toHaveBeenLastCalledWith('30d', { workflowId: WF })
  })

  it('400 on a bad period or workflow id; the engine status when it throws', async () => {
    expect((await get('?period=1y')).status).toBe(400)
    expect((await get('?workflowId=abc')).status).toBe(400)
    m.top.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 503 }))
    expect((await get()).status).toBe(503)
  })
})
