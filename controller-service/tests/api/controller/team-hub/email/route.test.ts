import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ sendTeamEmail: vi.fn() }))

import { POST } from '@controller/app/api/(controller)/controller/team-hub/email/route'
import { requireController } from '@/lib/controller-auth/gate'
import { sendTeamEmail } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/email', () => {
  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('email', { method: 'POST', body: { to: ['a@b.co'], subject: 's', body: 'b' } }))
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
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
