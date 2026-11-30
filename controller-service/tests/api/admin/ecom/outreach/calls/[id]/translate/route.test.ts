import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ translate: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/call-events', () => ({ translateCallTranscript: m.translate }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/calls/[id]/translate/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const get = (id = ID) => GET(new NextRequest(`http://localhost/api/admin/ecom/outreach/calls/${id}/translate`), { params: Promise.resolve({ id }) })
const result = { to: 'en', turns: ['Hello', null], at: '2026-11-30T10:00:00.000Z' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.translate.mockResolvedValue(result)
})

describe('GET /api/admin/ecom/outreach/calls/[id]/translate', () => {
  it('refuses an unauthenticated caller and a store admin', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
    expect(m.translate).not.toHaveBeenCalled()
  })

  it('returns the English turns under ecom_outreach:read, uncached by the browser', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(result)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
    expect(m.translate).toHaveBeenCalledWith(ID)
  })

  it('400 on a bad id, 404 when the call is gone, 500 on a failure', async () => {
    expect((await get('nope')).status).toBe(400)
    m.translate.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(404)
    m.translate.mockRejectedValueOnce(new Error('gateway down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await get()).status).toBe(500)
  })
})
