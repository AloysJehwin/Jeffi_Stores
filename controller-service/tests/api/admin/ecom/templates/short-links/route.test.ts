import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/messaging/proxy', () => ({ proxyStandardTemplates: vi.fn() }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/templates/short-links/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

const req = () => new NextRequest('http://localhost/api/admin/ecom/templates/short-links', { method: 'POST', body: JSON.stringify({ destination_url: 'https://x.test' }) })

describe('POST /api/admin/ecom/templates/short-links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
    vi.mocked(proxyStandardTemplates).mockResolvedValue(NextResponse.json({ code: 'abc', url: 'https://img.test/abc' }))
  })

  it('forwards to the shortener as the platform, gated on templates:write', async () => {
    const r = req()
    expect(await (await POST(r)).json()).toEqual({ code: 'abc', url: 'https://img.test/abc' })
    expect(proxyStandardTemplates).toHaveBeenCalledWith(r, '/short-links', 'templates:write')
  })

  it('passes the scope gate response through and 403s an admin who is not the platform administrator', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await POST(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'templates:write')
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a2', role: 'super_admin', scopes: ['templates:write'] } as any)
    const res = await POST(req())
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
    expect(proxyStandardTemplates).not.toHaveBeenCalled()
  })

  it('passes an upstream refusal through', async () => {
    vi.mocked(proxyStandardTemplates).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(req())).status).toBe(403)
  })
})
