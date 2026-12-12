import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/email', () => ({ sendTeamEmail: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/team-hub/email/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { sendTeamEmail } from '@/lib/team-hub/email'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/email', () => {
  it('POST is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('email', { method: 'POST', body: { to: ['a@b.co'], subject: 's', body: 'b' } }))
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(sendTeamEmail).not.toHaveBeenCalled()
  })

  it('sends through the caller\'s Gmail', async () => {
    vi.mocked(sendTeamEmail).mockResolvedValue({ id: 'g1' })
    const res = await POST(req('email', { method: 'POST', body: { to: ['a@b.co'], subject: 's', body: 'b' } }))
    expect(await res.json()).toEqual({ ok: true, id: 'g1' })
    expect(sendTeamEmail).toHaveBeenCalledWith('a1', { to: ['a@b.co'], subject: 's', body: 'b' })
  })

  it('400s on an invalid recipient, no recipients or an empty subject', async () => {
    expect((await POST(req('email', { method: 'POST', body: { to: ['nope'], subject: 's' } }))).status).toBe(400)
    expect((await POST(req('email', { method: 'POST', body: { to: [], subject: 's' } }))).status).toBe(400)
    expect((await POST(req('email', { method: 'POST', body: { to: ['a@b.co'], subject: ' ' } }))).status).toBe(400)
    expect(sendTeamEmail).not.toHaveBeenCalled()
  })

  it('409s when Google is not connected', async () => {
    const { TeamHubError } = await import('@/lib/team-hub/types')
    vi.mocked(sendTeamEmail).mockRejectedValue(new TeamHubError(409, 'Connect Google to send email'))
    expect((await POST(req('email', { method: 'POST', body: { to: ['a@b.co'], subject: 's' } }))).status).toBe(409)
  })
})
