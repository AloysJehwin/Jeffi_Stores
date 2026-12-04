import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@jeffi/draft-locks', () => ({
  DRAFT_RESOURCES: { product: { readScope: 'products:read' }, brand: { readScope: 'brands:read' } },
  DRAFT_RESOURCE_TYPES: ['product', 'brand'],
}))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/admin/draft-requests', () => ({ listDraftRequests: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/draft-locks/requests/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listDraftRequests } from '@/lib/admin/draft-requests'

const req = (qs = '') => new NextRequest(`http://localhost/api/admin/draft-locks/requests${qs}`)

describe('GET /api/admin/draft-locks/requests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(listDraftRequests).mockResolvedValue([{ id: 'r1' }] as any)
  })

  it('401s without a session (passive)', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await GET(req())).status).toBe(401)
    expect(authenticateAdmin).toHaveBeenCalledWith(expect.anything(), { passive: true })
    expect(listDraftRequests).not.toHaveBeenCalled()
  })

  it('defaults to the received box, pending only', async () => {
    const res = await GET(req())
    expect(await res.json()).toEqual({ box: 'received', items: [{ id: 'r1' }] })
    expect(listDraftRequests).toHaveBeenCalledWith('a1', 'received', ['product', 'brand'], true)
  })

  it('reads box=sent and state=all', async () => {
    const res = await GET(req('?box=sent&state=all'))
    expect((await res.json()).box).toBe('sent')
    expect(listDraftRequests).toHaveBeenCalledWith('a1', 'sent', ['product', 'brand'], false)
  })

  it('falls back to received and pending on unknown values', async () => {
    await GET(req('?box=other&state=weird'))
    expect(listDraftRequests).toHaveBeenCalledWith('a1', 'received', ['product', 'brand'], true)
  })

  it('passes only the types the caller can read', async () => {
    vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], scope: string) => scope === 'brands:read') as any)
    await GET(req())
    expect(listDraftRequests).toHaveBeenCalledWith('a1', 'received', ['brand'], true)
    expect(hasScope).toHaveBeenCalledWith('manager', [], 'products:read')
  })

  it('500s when the listing throws', async () => {
    vi.mocked(listDraftRequests).mockRejectedValue(new Error('db'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not load requests' })
  })
})
