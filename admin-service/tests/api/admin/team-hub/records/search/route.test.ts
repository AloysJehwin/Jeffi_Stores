import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/records', () => ({ RECORD_KINDS: ['order', 'invoice', 'product'], searchRecords: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/records/search/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { searchRecords } from '@/lib/team-hub/records'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const U = '11111111-1111-4111-8111-111111111111'
const V = { id: 'a1', role: 'manager', scopes: ['orders:read'] }
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

describe('GET team-hub/records/search', () => {
  it('is gated on team_hub:read', async () => {
    denied(403)
    expect((await GET(req('records/search?q=a'))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(searchRecords).not.toHaveBeenCalled()
  })

  it('400s on an empty query or an unknown kind', async () => {
    expect((await GET(req('records/search?q='))).status).toBe(400)
    expect((await GET(req('records/search?q=a&kind=nope'))).status).toBe(400)
  })

  it('returns hits for the viewer', async () => {
    vi.mocked(searchRecords).mockResolvedValue([{ kind: 'order', id: U, title: 'Order #1', subtitle: null }])
    const res = await GET(req('records/search?q=order%201&kind=order'))
    expect(await res.json()).toEqual({ hits: [{ kind: 'order', id: U, title: 'Order #1', subtitle: null }] })
    expect(searchRecords).toHaveBeenCalledWith(V, 'order 1', 'order')
  })
})
