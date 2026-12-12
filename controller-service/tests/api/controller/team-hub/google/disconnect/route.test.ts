import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ disconnectGoogle: vi.fn() }))

import { POST } from '@controller/app/api/(controller)/controller/team-hub/google/disconnect/route'
import { requireController } from '@/lib/controller-auth/gate'
import { disconnectGoogle } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/google/disconnect', () => {
  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('google/disconnect', { method: 'POST' }))
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(disconnectGoogle).not.toHaveBeenCalled()
  })

  it('disconnects the caller\'s Google', async () => {
    vi.mocked(disconnectGoogle).mockResolvedValue({ revoked: true })
    expect(await (await POST(req('google/disconnect', { method: 'POST' }))).json()).toEqual({ ok: true, revoked: true })
    expect(disconnectGoogle).toHaveBeenCalledWith('a1')
  })
})
