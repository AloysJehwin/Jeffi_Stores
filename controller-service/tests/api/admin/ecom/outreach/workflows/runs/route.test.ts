import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ search: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ searchRuns: m.search }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const get = (qs = '') => GET(new NextRequest(`http://localhost/x${qs}`))
const WF = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.search.mockResolvedValue([])
})

describe('GET /workflows/runs', () => {
  it('gates on the read scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('parses the filters and returns the runs', async () => {
    m.search.mockResolvedValue([{ id: 'r1' }])
    const res = await get(`?workflowId=${WF}&status=failed&source=webhook&test=0&q=%20asha%20&limit=20&before=2026-12-01T00:00:00Z`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ runs: [{ id: 'r1' }] })
    expect(m.search).toHaveBeenCalledWith({ workflowId: WF, status: 'failed', source: 'webhook', test: false, q: 'asha', limit: 20, before: '2026-12-01T00:00:00Z' })
  })

  it('parses the node, failure, tag, dry and meta.<key> filters', async () => {
    await get('?node=wa&failedNode=wa&errorCode=wa_send_failed&error=timeout&tag=refund&dry=1&meta.order=A-1')
    expect(m.search).toHaveBeenCalledWith({ node: 'wa', failedNode: 'wa', errorCode: 'wa_send_failed', error: 'timeout', tag: 'refund', dry: true, metaKey: 'order', metaValue: 'A-1' })
    await get('?dry=0')
    expect(m.search).toHaveBeenLastCalledWith({ dry: false })
    expect((await get('?dry=maybe')).status).toBe(400)
  })

  it('refuses bad filters', async () => {
    for (const qs of ['?status=nope', '?source=x', '?test=yes', '?workflowId=abc', '?limit=0', '?limit=500', `?q=${'x'.repeat(101)}`]) expect((await get(qs)).status).toBe(400)
    expect(m.search).not.toHaveBeenCalled()
  })
})
