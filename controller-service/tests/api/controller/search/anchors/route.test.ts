import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: null as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@controller/lib/search/components', () => ({ controllerComponentEntries: vi.fn(async () => [{ id: 'component:/team#c=a', kind: 'component', label: 'A', href: '/team#c=a' }]) }))

import { GET } from '@controller/app/api/(controller)/controller/search/anchors/route'
import { controllerComponentEntries } from '@controller/lib/search/components'

const req = () => new NextRequest('http://controller.localhost/api/controller/search/anchors?l=en')

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@x.test', role: 'viewer', sessionId: 's1' }
  vi.mocked(controllerComponentEntries).mockClear()
})

describe('GET /api/controller/search/anchors', () => {
  it('needs a controller session', async () => {
    h.session = null
    expect((await GET(req())).status).toBe(401)
    expect(controllerComponentEntries).not.toHaveBeenCalled()
  })

  it('is open to any member and filters by their own scopes', async () => {
    const res = await GET(req())
    expect(h.scope).toBeNull()
    expect(res.headers.get('cache-control')).toBe('private, max-age=300')
    expect(await res.json()).toEqual({ entries: [{ id: 'component:/team#c=a', kind: 'component', label: 'A', href: '/team#c=a' }] })
    expect(controllerComponentEntries).toHaveBeenCalledWith(h.session)
  })
})
