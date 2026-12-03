import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ logs: vi.fn(), query: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ listRunLogs: m.logs }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/logs/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const RUN = '11111111-1111-4111-8111-111111111111'
const get = (qs = '', runId = RUN) => GET(new NextRequest(`http://localhost/x${qs}`), { params: Promise.resolve({ runId }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.query.mockResolvedValue({ rows: [{ '?column?': 1 }] })
  m.logs.mockResolvedValue([{ id: '5' }])
})

describe('GET /workflows/runs/[runId]/logs', () => {
  it('gates on the read scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(m.logs).not.toHaveBeenCalled()
  })

  it('returns the logs after a cursor', async () => {
    const res = await get('?after=4&limit=50')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ logs: [{ id: '5' }] })
    expect(m.logs).toHaveBeenCalledWith(RUN, { afterId: '4', limit: 50 })
  })

  it('400 on bad input, 404 when the run does not exist', async () => {
    expect((await get('', 'nope')).status).toBe(400)
    expect((await get('?after=x')).status).toBe(400)
    expect((await get('?limit=0')).status).toBe(400)
    m.query.mockResolvedValueOnce({ rows: [] })
    expect((await get()).status).toBe(404)
  })
})
