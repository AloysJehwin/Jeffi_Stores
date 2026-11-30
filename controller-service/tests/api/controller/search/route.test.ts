import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'viewer', sessionId: 's1' } as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@controller/lib/search/entities', () => ({ searchControllerRecords: vi.fn(async () => [{ type: 'tenants', label: 'Stores', items: [] }]) }))

import { GET } from '@controller/app/api/(controller)/controller/search/route'
import { searchControllerRecords } from '@controller/lib/search/entities'

const req = (q?: string) => new NextRequest(`http://controller.localhost/api/controller/search${q === undefined ? '' : `?q=${encodeURIComponent(q)}`}`)

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@x.test', role: 'viewer', sessionId: 's1' }
  vi.mocked(searchControllerRecords).mockClear()
})

describe('GET /api/controller/search', () => {
  it('needs a controller session', async () => {
    h.session = null
    expect((await GET(req('acme'))).status).toBe(401)
  })

  it('is open to any member (no fixed scope) and searches as them', async () => {
    const res = await GET(req('acme'))
    expect(h.scope).toBeNull()
    expect(await res.json()).toEqual({ groups: [{ type: 'tenants', label: 'Stores', items: [] }] })
    expect(searchControllerRecords).toHaveBeenCalledWith('acme', h.session)
  })

  it('treats a missing q as empty', async () => {
    await GET(req())
    expect(searchControllerRecords).toHaveBeenCalledWith('', h.session)
  })

  it('answers a failure as a 500 without the detail', async () => {
    vi.mocked(searchControllerRecords).mockRejectedValueOnce(new Error('db down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await GET(req('acme'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Internal server error' })
  })
})
