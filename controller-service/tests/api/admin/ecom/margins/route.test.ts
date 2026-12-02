import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/billing/margins', () => ({ loadMargins: vi.fn(), saveMargin: vi.fn() }))

import { GET, PUT } from '@controller/app/api/(admin)/admin/ecom/margins/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { loadMargins, saveMargin } from '@/lib/billing/margins'

const url = 'http://localhost/api/admin/ecom/margins'
const put = (body: unknown) => new NextRequest(url, { method: 'PUT', body: JSON.stringify(body) })

describe('/api/admin/ecom/margins', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a', role: 'super_admin', scopes: [] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    vi.mocked(loadMargins).mockResolvedValue({ ai: 200, shipping: 40 })
    vi.mocked(saveMargin).mockResolvedValue(150)
  })

  it('returns both margins on ecom_billing:read, forcing a fresh load', async () => {
    const res = await GET(new NextRequest(url))
    expect(await res.json()).toEqual({ ai: 200, shipping: 40 })
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_billing:read')
    expect(loadMargins).toHaveBeenCalledWith(true)
  })

  it('refuses a non-platform admin and a missing scope', async () => {
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(new NextRequest(url))).status).toBe(403)
    expect((await PUT(put({ kind: 'ai', marginPct: 100 }))).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await PUT(put({ kind: 'ai', marginPct: 100 }))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_billing:write')
    expect(saveMargin).not.toHaveBeenCalled()
  })

  it('saves a margin and returns the stored values', async () => {
    vi.mocked(loadMargins).mockResolvedValue({ ai: 150, shipping: 40 })
    const res = await PUT(put({ kind: 'ai', marginPct: 150 }))
    expect(res.status).toBe(200)
    expect(saveMargin).toHaveBeenCalledWith('ai', 150)
    expect(await res.json()).toEqual({ ai: 150, shipping: 40 })
  })

  it('validates kind and percentage', async () => {
    expect((await PUT(put({ kind: 'messaging', marginPct: 10 }))).status).toBe(400)
    expect((await PUT(put({ kind: 'ai', marginPct: -1 }))).status).toBe(400)
    expect((await PUT(put({ kind: 'ai', marginPct: 1001 }))).status).toBe(400)
    expect((await PUT(put({ kind: 'shipping', marginPct: '40' }))).status).toBe(400)
    expect(saveMargin).not.toHaveBeenCalled()
  })

  it('reports a storage failure', async () => {
    vi.mocked(saveMargin).mockRejectedValue(new Error('db down'))
    const res = await PUT(put({ kind: 'shipping', marginPct: 40 }))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('db down')
    vi.mocked(loadMargins).mockRejectedValue(new Error('boom'))
    expect((await GET(new NextRequest(url))).status).toBe(500)
  })
})
