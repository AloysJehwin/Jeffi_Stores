import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/messaging/proxy', () => ({ proxyStandardTemplates: vi.fn() }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/templates/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

const req = (m: string, qs = '') => new NextRequest(`http://localhost/api/admin/ecom/templates${qs}`, { method: m })

describe('/api/admin/ecom/templates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
    vi.mocked(proxyStandardTemplates).mockResolvedValue(NextResponse.json({ items: [] }))
  })

  it('GET lists the standard templates through the proxy, gated on templates:read', async () => {
    const r = req('GET', '?channel=sms')
    expect(await (await GET(r)).json()).toEqual({ items: [] })
    expect(proxyStandardTemplates).toHaveBeenCalledWith(r, '/v2/templates', 'templates:read')
  })

  it('POST creates one, gated on templates:write', async () => {
    const r = req('POST')
    await POST(r)
    expect(proxyStandardTemplates).toHaveBeenCalledWith(r, '/v2/templates', 'templates:write')
  })

  it('asks for the read scope on GET and the write scope on POST', async () => {
    await GET(req('GET'))
    await POST(req('POST'))
    expect(vi.mocked(requireAdminScope).mock.calls.map(c => c[1])).toEqual(['templates:read', 'templates:write'])
  })

  it('passes the scope gate response through and 403s an admin who is not the platform administrator', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await GET(req('GET'))).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a2', role: 'super_admin', scopes: ['templates:write'] } as any)
    for (const res of [await GET(req('GET')), await POST(req('POST'))]) {
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
    }
    expect(proxyStandardTemplates).not.toHaveBeenCalled()
  })

  it('passes an upstream refusal and failure through', async () => {
    vi.mocked(proxyStandardTemplates).mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await POST(req('POST'))).status).toBe(403)
    vi.mocked(proxyStandardTemplates).mockResolvedValueOnce(NextResponse.json({ error: 'bad' }, { status: 502 }))
    expect((await GET(req('GET'))).status).toBe(502)
  })
})
