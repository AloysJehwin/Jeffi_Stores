import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/browse', () => ({ browseRecords: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/records/browse/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { browseRecords } from '@/lib/team-hub/browse'
import { TeamHubError } from '@/lib/team-hub/types'

const req = (qs: string) => new NextRequest(`http://localhost/api/admin/team-hub/records/browse${qs}`)
const V = { id: 'a1', role: 'manager', scopes: ['orders:read'] }
const PAGE = { rows: [], hasMore: false, count: 0, capped: false }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

describe('GET team-hub/records/browse', () => {
  it('is gated on team_hub:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req('?kind=order'))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(browseRecords).not.toHaveBeenCalled()
  })

  it('400s on a missing or unknown kind, a bad page or oversize filters', async () => {
    for (const qs of ['', '?kind=nope', '?kind=variant', '?kind=order&page=0', '?kind=order&page=41', '?kind=order&page=x', `?kind=order&filters=${'a'.repeat(4001)}`]) {
      expect((await GET(req(qs))).status).toBe(400)
    }
    expect(browseRecords).not.toHaveBeenCalled()
  })

  it('passes the parsed arguments and returns the page', async () => {
    vi.mocked(browseRecords).mockResolvedValue(PAGE)
    const res = await GET(req('?kind=order&page=2&filters=status%3Dpaid%26search%3D10'))
    expect(await res.json()).toEqual(PAGE)
    const [viewer, kind, filters, page] = vi.mocked(browseRecords).mock.calls[0]
    expect(viewer).toEqual(V)
    expect(kind).toBe('order')
    expect(filters.get('status')).toBe('paid')
    expect(filters.get('search')).toBe('10')
    expect(page).toBe(2)
  })

  it('defaults to page 1 and no filters', async () => {
    vi.mocked(browseRecords).mockResolvedValue(PAGE)
    await GET(req('?kind=pickup'))
    const [, kind, filters, page] = vi.mocked(browseRecords).mock.calls[0]
    expect([kind, [...filters.keys()], page]).toEqual(['pickup', [], 1])
  })

  it('maps a TeamHubError to its status', async () => {
    vi.mocked(browseRecords).mockRejectedValue(new TeamHubError(403, "You can't see those records"))
    const res = await GET(req('?kind=order'))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: "You can't see those records" })
  })
})
