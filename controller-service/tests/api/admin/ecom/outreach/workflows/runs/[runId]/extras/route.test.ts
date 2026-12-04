import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ extras: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ getRunExtras: m.extras }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/extras/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const RUN = '11111111-1111-4111-8111-111111111111'
const get = (runId = RUN) => GET(new NextRequest('http://localhost/x'), { params: Promise.resolve({ runId }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.extras.mockResolvedValue({ annotation: null, meta: {}, events: [], branches: [] })
})

describe('GET /workflows/runs/[runId]/extras', () => {
  it('gates on the read scope', async () => {
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('returns the extras; 404 for a missing run; 400 for a bad id', async () => {
    expect(await (await get()).json()).toEqual({ annotation: null, meta: {}, events: [], branches: [] })
    expect(m.extras).toHaveBeenCalledWith(RUN)
    m.extras.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(404)
    expect((await get('nope')).status).toBe(400)
    m.extras.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 503 }))
    expect((await get()).status).toBe(503)
  })
})
