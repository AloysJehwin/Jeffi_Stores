import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/messaging/proxy', () => ({ proxyAdminMessaging: vi.fn() }))

import { DELETE, GET, POST } from '@admin/app/api/(admin)/admin/messaging-templates/wa/library/route'
import { proxyAdminMessaging } from '@/lib/messaging/proxy'

const req = (method: string, qs = '') => new NextRequest(`http://localhost/api/admin/messaging-templates/wa/library${qs}`, { method })

describe('/api/admin/messaging-templates/wa/library', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET browses on templates:read, POST and DELETE change on templates:write', async () => {
    vi.mocked(proxyAdminMessaging).mockResolvedValue(NextResponse.json({ ok: true }))
    const g = req('GET', '?domain=orders&lang=hi')
    expect(await (await GET(g)).json()).toEqual({ ok: true })
    expect(proxyAdminMessaging).toHaveBeenCalledWith(g, '/wa/library', 'templates:read')
    const p = req('POST')
    await POST(p)
    expect(proxyAdminMessaging).toHaveBeenCalledWith(p, '/wa/library', 'templates:write')
    const d = req('DELETE')
    await DELETE(d)
    expect(proxyAdminMessaging).toHaveBeenCalledWith(d, '/wa/library', 'templates:write')
  })

  it('passes a rejection and an upstream failure through', async () => {
    vi.mocked(proxyAdminMessaging).mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await POST(req('POST'))).status).toBe(403)
    vi.mocked(proxyAdminMessaging).mockResolvedValueOnce(NextResponse.json({ error: 'down' }, { status: 502 }))
    expect((await GET(req('GET'))).status).toBe(502)
  })
})
