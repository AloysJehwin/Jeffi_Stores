import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/messaging/proxy', () => ({ proxyStandardTemplates: vi.fn() }))

import { GET, POST, PUT, DELETE } from '@controller/app/api/(admin)/admin/ecom/templates/[...path]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) })
const req = (m: string) => new NextRequest('http://localhost/api/admin/ecom/templates/a/b', { method: m })

describe('/api/admin/ecom/templates/[...path]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
    vi.mocked(proxyStandardTemplates).mockResolvedValue(NextResponse.json({ ok: true }))
  })

  it('GET is gated on templates:read and encodes each segment', async () => {
    const r = req('GET')
    await GET(r, ctx(['sms', 'order shipped']))
    expect(requireAdminScope).toHaveBeenCalledWith(r, 'templates:read')
    expect(proxyStandardTemplates).toHaveBeenCalledWith(r, '/v2/templates/sms/order%20shipped', 'templates:read')
  })

  for (const [name, fn] of [['POST', POST], ['PUT', PUT], ['DELETE', DELETE]] as const) {
    it(`${name} is gated on templates:write`, async () => {
      const r = req(name)
      await fn(r, ctx(['id1', 'publish']))
      expect(requireAdminScope).toHaveBeenCalledWith(r, 'templates:write')
      expect(proxyStandardTemplates).toHaveBeenCalledWith(r, '/v2/templates/id1/publish', 'templates:write')
    })
  }

  it('reaches preview, validate and the WhatsApp approval routes', async () => {
    await POST(req('POST'), ctx(['preview']))
    await POST(req('POST'), ctx(['wa', 'submit-approval']))
    await POST(req('POST'), ctx(['wa', 'sync-approval']))
    expect(vi.mocked(proxyStandardTemplates).mock.calls.map(c => c[1])).toEqual(['/v2/templates/preview', '/v2/templates/wa/submit-approval', '/v2/templates/wa/sync-approval'])
  })

  it('passes the scope gate response through and 403s an admin who is not the platform administrator', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await DELETE(req('DELETE'), ctx(['id1']))).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a2', role: 'super_admin', scopes: ['templates:write'] } as any)
    const res = await PUT(req('PUT'), ctx(['id1']))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
    expect(proxyStandardTemplates).not.toHaveBeenCalled()
  })

  it('passes an upstream refusal through', async () => {
    vi.mocked(proxyStandardTemplates).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await DELETE(req('DELETE'), ctx(['id1']))).status).toBe(403)
  })
})
