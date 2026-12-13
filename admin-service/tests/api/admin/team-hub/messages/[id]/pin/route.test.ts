import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/pins', () => ({ setPin: vi.fn() }))

import { POST, DELETE } from '@admin/app/api/(admin)/admin/team-hub/messages/[id]/pin/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { setPin } from '@/lib/team-hub/pins'
import { TeamHubError } from '@/lib/team-hub/types'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'x1' }) }
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

const call = (fn: typeof POST) => fn(req('messages/x1/pin', { method: 'POST' }), ctx)

describe('team-hub/messages/[id]/pin', () => {
  it('is gated on team_hub:write for both verbs', async () => {
    denied(401)
    expect((await call(POST)).status).toBe(401)
    denied(403)
    expect((await call(DELETE)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(setPin).not.toHaveBeenCalled()
  })

  it('pins and unpins', async () => {
    vi.mocked(setPin).mockResolvedValue({ pinnedAt: 't', pinnedBy: 'a1' })
    expect(await (await call(POST)).json()).toEqual({ pinnedAt: 't', pinnedBy: 'a1' })
    expect(setPin).toHaveBeenLastCalledWith('a1', 'x1', true)
    vi.mocked(setPin).mockResolvedValue({ pinnedAt: null, pinnedBy: null })
    await call(DELETE)
    expect(setPin).toHaveBeenLastCalledWith('a1', 'x1', false)
  })

  it('404s for a message the member can not see', async () => {
    vi.mocked(setPin).mockRejectedValue(new TeamHubError(404, 'Message not found'))
    expect((await call(POST)).status).toBe(404)
  })
})
