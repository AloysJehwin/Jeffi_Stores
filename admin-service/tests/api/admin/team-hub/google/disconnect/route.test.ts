import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/google-account', () => ({ disconnectGoogle: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/team-hub/google/disconnect/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { disconnectGoogle } from '@/lib/team-hub/google-account'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/google/disconnect', () => {
  it('POST is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('google/disconnect', { method: 'POST' }))
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(disconnectGoogle).not.toHaveBeenCalled()
  })

  it('disconnects the caller\'s Google', async () => {
    vi.mocked(disconnectGoogle).mockResolvedValue({ revoked: true })
    expect(await (await POST(req('google/disconnect', { method: 'POST' }))).json()).toEqual({ ok: true, revoked: true })
    expect(disconnectGoogle).toHaveBeenCalledWith('a1')
  })
})
