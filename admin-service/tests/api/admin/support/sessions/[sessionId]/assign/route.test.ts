import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminChat: vi.fn(), agentRef: vi.fn() }))
vi.mock('@/lib/support/inbox/assign', () => ({ assignChat: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/support/sessions/[sessionId]/assign/route'
import { adminChat, agentRef } from '@/lib/support/http'
import { assignChat } from '@/lib/support/inbox/assign'

const ctx = { params: Promise.resolve({ sessionId: 's1' }) }
const ID = '3f2b8f0e-5a41-4c43-9d1b-0a9d3f6b7c10'
const req = (body: unknown) => new NextRequest('http://localhost/api/admin/support/sessions/s1/assign', { method: 'POST', body: JSON.stringify(body) })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const admin = { adminId: 'a1' }
const me = { adminId: 'a1', name: 'Agent', lang: 'en' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminChat).mockResolvedValue({ admin, session: { id: 's1', status: 'open' } } as any)
  vi.mocked(agentRef).mockResolvedValue(me as any)
})

describe('POST /api/admin/support/sessions/[sessionId]/assign', () => {
  it('rejects unauthenticated and missing customers:write', async () => {
    vi.mocked(adminChat).mockResolvedValueOnce(deny(401))
    expect((await POST(req({ adminId: ID }), ctx)).status).toBe(401)
    vi.mocked(adminChat).mockResolvedValueOnce(deny(403))
    expect((await POST(req({ adminId: ID }), ctx)).status).toBe(403)
    expect(adminChat).toHaveBeenCalledWith(expect.anything(), 's1', 'customers:write')
    expect(assignChat).not.toHaveBeenCalled()
  })

  it('returns 409 for a closed chat', async () => {
    vi.mocked(adminChat).mockResolvedValue({ admin, session: { id: 's1', status: 'closed' } } as any)
    expect((await POST(req({ adminId: ID }), ctx)).status).toBe(409)
    expect(assignChat).not.toHaveBeenCalled()
  })

  it('rejects a body that is not a uuid or null', async () => {
    expect((await POST(req({ adminId: 'x' }), ctx)).status).toBe(400)
    expect((await POST(req({}), ctx)).status).toBe(400)
  })

  it('assigns the chat and returns the session', async () => {
    vi.mocked(assignChat).mockResolvedValue({ session: { id: 's1', assignee: ID } } as any)
    const res = await POST(req({ adminId: ID }), ctx)
    expect(await res.json()).toEqual({ session: { id: 's1', assignee: ID } })
    expect(assignChat).toHaveBeenCalledWith('s1', me, ID)
  })

  it('unassigns with null', async () => {
    vi.mocked(assignChat).mockResolvedValue({ session: { id: 's1' } } as any)
    await POST(req({ adminId: null }), ctx)
    expect(assignChat).toHaveBeenCalledWith('s1', me, null)
  })

  it('returns 422 when the assignment is refused', async () => {
    vi.mocked(assignChat).mockResolvedValue({ error: 'Not on the team' } as any)
    const res = await POST(req({ adminId: ID }), ctx)
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'Not on the team' })
  })

  it('reports a failure readably', async () => {
    vi.mocked(assignChat).mockRejectedValue(new Error('db'))
    expect((await POST(req({ adminId: ID }), ctx)).status).toBe(500)
  })
})
