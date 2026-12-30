import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/documents/proxy', () => ({ proxyAdminDocs: vi.fn() }))

import * as list from '@admin/app/api/(admin)/admin/inventory/po/[id]/shipments/route'
import * as one from '@admin/app/api/(admin)/admin/inventory/po/[id]/shipments/[sid]/route'
import * as cancel from '@admin/app/api/(admin)/admin/inventory/po/[id]/shipments/[sid]/cancel/route'
import * as status from '@admin/app/api/(admin)/admin/inventory/po/[id]/shipments/[sid]/status/route'
import * as upload from '@admin/app/api/(admin)/admin/inventory/po/[id]/shipments/[sid]/documents/route'
import * as paper from '@admin/app/api/(admin)/admin/inventory/po/[id]/shipments/[sid]/documents/[did]/route'
import * as open from '@admin/app/api/(admin)/admin/inventory/po/shipments/route'
import { proxyAdminDocs } from '@/lib/documents/proxy'

const req = (method = 'GET') => new NextRequest('http://localhost/api/admin/inventory/po/po1/shipments', { method })
const p = (v: Record<string, string>) => ({ params: Promise.resolve(v) }) as any

describe('purchase order shipment routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(proxyAdminDocs).mockImplementation(async () => NextResponse.json({ ok: true }))
  })

  it('reads with inventory:read and changes with inventory:write, on the same document-service path', async () => {
    const r = req()
    await list.GET(r, p({ id: 'po1' }))
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(r, '/admin/inventory/po/po1/shipments', 'inventory:read')
    await list.POST(r, p({ id: 'po1' }))
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(r, '/admin/inventory/po/po1/shipments', 'inventory:write')
    await one.PATCH(r, p({ id: 'po1', sid: 's1' }))
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(r, '/admin/inventory/po/po1/shipments/s1', 'inventory:write')
    await cancel.POST(r, p({ id: 'po1', sid: 's1' }))
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(r, '/admin/inventory/po/po1/shipments/s1/cancel', 'inventory:write')
    await status.POST(r, p({ id: 'po1', sid: 's1' }))
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(r, '/admin/inventory/po/po1/shipments/s1/status', 'inventory:write')
    await upload.POST(r, p({ id: 'po1', sid: 's1' }))
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(r, '/admin/inventory/po/po1/shipments/s1/documents', 'inventory:write')
    await open.GET(r)
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(r, '/admin/inventory/po/shipments', 'inventory:read')
  })

  it('serves a paper with no sniffing and no cache', async () => {
    vi.mocked(proxyAdminDocs).mockResolvedValueOnce(new NextResponse('%PDF', { headers: { 'content-type': 'application/pdf' } }))
    const res = await paper.GET(req(), p({ id: 'po1', sid: 's1', did: 'd1' }))
    expect(proxyAdminDocs).toHaveBeenLastCalledWith(expect.anything(), '/admin/inventory/po/po1/shipments/s1/documents/d1', 'inventory:read')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toMatch(/^default-src 'none'/)
    expect(res.headers.get('content-security-policy')).not.toContain('sandbox')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  it('passes a refusal through', async () => {
    vi.mocked(proxyAdminDocs).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await list.POST(req('POST'), p({ id: 'po1' }))).status).toBe(403)
  })
})
