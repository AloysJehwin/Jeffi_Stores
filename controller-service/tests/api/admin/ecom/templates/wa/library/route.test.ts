import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/messaging/proxy', () => ({ proxyStandardTemplates: vi.fn() }))

import { DELETE, GET, POST } from '@controller/app/api/(admin)/admin/ecom/templates/wa/library/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

const req = (method: string, qs = '') => new NextRequest(`http://localhost/api/admin/ecom/templates/wa/library${qs}`, { method })

describe('/api/admin/ecom/templates/wa/library', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
    vi.mocked(proxyStandardTemplates).mockResolvedValue(NextResponse.json({ items: [] }))
  })

  it('forwards GET on templates:read and POST / DELETE on templates:write', async () => {
    const g = req('GET', '?domain=merchants')
    expect(await (await GET(g)).json()).toEqual({ items: [] })
    const p = req('POST')
    await POST(p)
    const d = req('DELETE')
    await DELETE(d)
    expect(vi.mocked(proxyStandardTemplates).mock.calls).toEqual([[g, '/wa/library', 'templates:read'], [p, '/wa/library', 'templates:write'], [d, '/wa/library', 'templates:write']])
    expect(vi.mocked(requireAdminScope).mock.calls.map(c => c[1])).toEqual(['templates:read', 'templates:write', 'templates:write'])
  })

  it('passes the scope gate through and 403s an admin who is not the platform administrator', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await GET(req('GET'))).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a2', role: 'super_admin', scopes: ['templates:write'] } as any)
    const res = await POST(req('POST'))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
    expect(proxyStandardTemplates).not.toHaveBeenCalled()
  })

  it('passes an upstream failure through', async () => {
    vi.mocked(proxyStandardTemplates).mockResolvedValueOnce(NextResponse.json({ error: 'bad' }, { status: 502 }))
    expect((await DELETE(req('DELETE'))).status).toBe(502)
  })
})
