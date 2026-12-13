import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/media', () => ({ channelMedia: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/channels/[id]/media/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { channelMedia } from '@/lib/team-hub/media'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'x1' }) }
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

describe('GET team-hub/channels/[id]/media', () => {
  it('is gated on team_hub:read', async () => {
    denied(403)
    expect((await GET(req('channels/x1/media'), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(channelMedia).not.toHaveBeenCalled()
  })

  it('400s on an unknown type', async () => {
    expect((await GET(req('channels/x1/media?type=zip'), ctx)).status).toBe(400)
  })

  it('defaults to media and passes the type through', async () => {
    vi.mocked(channelMedia).mockResolvedValue({ items: [] })
    await GET(req('channels/x1/media'), ctx)
    expect(channelMedia).toHaveBeenLastCalledWith('a1', 'x1', 'media')
    await GET(req('channels/x1/media?type=records'), ctx)
    expect(channelMedia).toHaveBeenLastCalledWith('a1', 'x1', 'records')
  })
})
