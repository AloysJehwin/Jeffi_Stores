import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'viewer', scopes: null, preset: null, sessionId: 's1' } as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@/lib/admin-agent/turn', () => ({ runTurn: vi.fn(async () => ({ status: 200, body: { conversationId: 'c1', message: 'hi' } })) }))
vi.mock('@controller/lib/controller-agent/kit', () => ({
  CONTROLLER_KIT: { id: 'controller' },
  controllerActor: (s: { userId: string; role: string }, scopes: string[]) => ({ adminId: s.userId, role: s.role, scopes }),
}))
vi.mock('@controller/lib/controller-agent/conversations', () => ({
  startTurn: vi.fn(async (_u: string, id?: string) => (id === 'theirs' ? null : id || 'c1')),
  addUserMessage: vi.fn(async () => {}),
}))

import { POST } from '@controller/app/api/(controller)/controller/agent/chat/route'
import { runTurn } from '@/lib/admin-agent/turn'
import { addUserMessage } from '@controller/lib/controller-agent/conversations'

const req = (body: unknown, accept?: string) =>
  new NextRequest('http://controller.localhost/api/controller/agent/chat', { method: 'POST', body: JSON.stringify(body), headers: accept ? { accept } : {} })

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@x.test', role: 'viewer', scopes: null, preset: null, sessionId: 's1' }
  vi.mocked(runTurn).mockClear()
  vi.mocked(addUserMessage).mockClear()
})

describe('POST /api/controller/agent/chat', () => {
  it('needs a controller session with overview:read', async () => {
    expect((await POST(req({ message: 'hi' }))).status).toBe(200)
    expect(h.scope).toBe('overview:read')
    h.session = null
    expect((await POST(req({ message: 'hi' }))).status).toBe(401)
  })

  it('rejects an empty or over-long message', async () => {
    expect((await POST(req({ message: '  ' }))).status).toBe(400)
    expect((await POST(req({ message: 'x'.repeat(2001) }))).status).toBe(400)
  })

  it("refuses someone else's conversation", async () => {
    expect((await POST(req({ message: 'hi', conversationId: 'theirs' }))).status).toBe(403)
    expect(runTurn).not.toHaveBeenCalled()
  })

  it('runs the turn with the controller kit and answers JSON', async () => {
    const res = await POST(req({ message: 'how are we doing', retry: true }))
    expect(await res.json()).toEqual({ conversationId: 'c1', message: 'hi' })
    expect(addUserMessage).toHaveBeenCalledWith('u1', 'c1', 'how are we doing', true)
    expect(vi.mocked(runTurn).mock.calls[0][0]).toMatchObject({ conversationId: 'c1', kit: { id: 'controller' }, admin: { adminId: 'u1', role: 'viewer' } })
  })

  it('streams meta then done over SSE', async () => {
    const res = await POST(req({ message: 'hi' }, 'text/event-stream'))
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const text = await res.text()
    expect(text).toContain('event: meta')
    expect(text).toContain('event: done')
  })
})
