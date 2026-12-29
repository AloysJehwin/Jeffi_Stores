import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@controller/lib/outreach/kpis/report', () => ({ getOutreachKpis: m.get }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/kpis/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const get = (qs = '') => GET(new NextRequest(`http://localhost/x${qs}`))
const id = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.get.mockResolvedValue({ calls: { calls: 3 } })
})

describe('GET /workflows/kpis', () => {
  it('gates on :read', async () => {
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(m.get).toHaveBeenCalledTimes(1)
  })

  it('passes the period and every filter through', async () => {
    const res = await get(`?from=2026-12-01&to=2026-12-20&workflowId=${id}&versionId=${id}&program=showcase&agentRef=showcase-offer%2F2026-12-09.1&owner=a1`)
    expect(res.status).toBe(200)
    expect((await res.json()).kpis).toEqual({ calls: { calls: 3 } })
    expect(m.get).toHaveBeenCalledWith({ from: '2026-12-01', to: '2026-12-20', workflowId: id, versionId: id, program: 'showcase', agentRef: 'showcase-offer/2026-12-09.1', owner: 'a1' })
    await get()
    expect(m.get).toHaveBeenLastCalledWith({})
  })

  it('asks for test runs only with tests=1, and refuses another value', async () => {
    await get('?tests=1')
    expect(m.get).toHaveBeenLastCalledWith({ tests: true })
    expect((await get('?tests=yes')).status).toBe(400)
    expect(m.get).toHaveBeenCalledTimes(1)
  })

  it('refuses a bad date or id', async () => {
    expect((await get('?from=1-12-2026')).status).toBe(400)
    expect((await get('?workflowId=nope')).status).toBe(400)
    expect((await get('?versionId=nope')).status).toBe(400)
    expect(m.get).not.toHaveBeenCalled()
  })

  it('answers 500 when the report fails', async () => {
    m.get.mockRejectedValueOnce(new Error('db down'))
    expect((await get()).status).toBe(500)
  })
})
