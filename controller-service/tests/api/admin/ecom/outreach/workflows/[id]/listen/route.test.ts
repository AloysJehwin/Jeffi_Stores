import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ state: vi.fn(), listen: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/webhooks', () => ({
  getListenState: (...a: unknown[]) => m.state(...a),
  setListening: (...a: unknown[]) => m.listen(...a),
  triggerUrl: (id: string) => `https://x/api/webhooks/outreach-workflows/${id}`,
  testUrl: (id: string) => `https://x/api/webhooks/outreach-workflows/${id}/test`,
  webhookPathUrl: (p: string, test?: boolean) => `https://x/api/webhooks/outreach-workflows/${test ? 'w-test' : 'w'}/${p}`,
  formPageUrl: (p: string, test?: boolean) => `https://x/api/webhooks/outreach-workflows/${test ? 'form-test' : 'form'}/${p}`,
  chatPageUrl: (p: string) => `https://x/api/webhooks/outreach-workflows/chat/${p}`,
}))

import { DELETE, GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/listen/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = (method: string) => new NextRequest('http://localhost/x', { method })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.state.mockResolvedValue({ graph: { nodes: [], edges: [] }, listening: true, until: '2026-12-05T10:02:00.000Z', sample: { body: { a: 1 }, headers: {}, at: '2026-12-05T10:00:00.000Z' } })
  m.listen.mockResolvedValue('2026-12-05T10:02:00.000Z')
})

describe('workflows/[id]/listen', () => {
  it('GET reads the state with the read scope', async () => {
    const r = await GET(req('GET'), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    expect(await r.json()).toMatchObject({ listening: true, until: '2026-12-05T10:02:00.000Z', sample: { body: { a: 1 } }, testUrl: `https://x/api/webhooks/outreach-workflows/${ID}/test` })
  })

  it('POST and DELETE need the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await POST(req('POST'), ctx())).status).toBe(401)
    await POST(req('POST'), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    expect(m.listen).toHaveBeenLastCalledWith(ID, true)
    await DELETE(req('DELETE'), ctx())
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    expect(m.listen).toHaveBeenLastCalledWith(ID, false)
  })

  it('400 on a malformed id and 404 for a missing workflow', async () => {
    expect((await GET(req('GET'), ctx('nope'))).status).toBe(400)
    m.listen.mockResolvedValueOnce(null)
    expect((await POST(req('POST'), ctx())).status).toBe(404)
    m.state.mockResolvedValueOnce(null)
    expect((await GET(req('GET'), ctx())).status).toBe(404)
  })
})
