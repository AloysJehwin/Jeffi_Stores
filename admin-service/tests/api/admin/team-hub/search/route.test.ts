import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/search', () => ({ searchMessages: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/search/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { searchMessages } from '@/lib/team-hub/search'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const U = '11111111-1111-4111-8111-111111111111'
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

describe('GET team-hub/search', () => {
  it('is gated on team_hub:read', async () => {
    denied(403)
    expect((await GET(req('search?q=hello'))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(searchMessages).not.toHaveBeenCalled()
  })

  it('400s on a one-character query, a bad channel or type', async () => {
    expect((await GET(req('search?q=a'))).status).toBe(400)
    expect((await GET(req('search?q=hello&channel=x'))).status).toBe(400)
    expect((await GET(req('search?q=hello&type=zip'))).status).toBe(400)
  })

  it('searches messages by default and files on request', async () => {
    vi.mocked(searchMessages).mockResolvedValue([])
    expect(await (await GET(req(`search?q=hello&channel=${U}`))).json()).toEqual({ results: [] })
    expect(searchMessages).toHaveBeenLastCalledWith('a1', { q: 'hello', channelId: U, type: 'messages' })
    await GET(req('search?q=invoice&type=files'))
    expect(searchMessages).toHaveBeenLastCalledWith('a1', { q: 'invoice', channelId: undefined, type: 'files' })
  })
})
