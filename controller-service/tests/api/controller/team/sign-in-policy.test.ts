import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'administrator', sessionId: 's1' } as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@controller/lib/team-access/sign-in-policy', () => ({
  readSignInPolicy: vi.fn(async () => ({ policy: { requirePasskeyRoles: [] }, customised: false, updatedAt: null })),
  writeSignInPolicy: vi.fn(async (_s: unknown, raw: any) => ({ policy: raw, customised: true, updatedAt: '2026-12-01T00:00:00.000Z' })),
}))

import { GET, PUT } from '@controller/app/api/(controller)/controller/team/sign-in-policy/route'
import { writeSignInPolicy } from '@controller/lib/team-access/sign-in-policy'

const req = (method = 'GET', body?: unknown) =>
  new NextRequest('http://controller.localhost/api/controller/team/sign-in-policy', { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@x.test', role: 'administrator', sessionId: 's1' }
})

describe('team sign-in policy API', () => {
  it('reads the policy with team:read', async () => {
    const res = await GET(req())
    expect(h.scope).toBe('team:read')
    expect(await res.json()).toMatchObject({ customised: false })
  })

  it('saves it with team:write, as the signed-in member', async () => {
    const res = await PUT(req('PUT', { requirePasskeyRoles: ['super_admin'] }))
    expect(h.scope).toBe('team:write')
    expect(writeSignInPolicy).toHaveBeenCalledWith(h.session, { requirePasskeyRoles: ['super_admin'] }, expect.anything())
    expect(await res.json()).toMatchObject({ customised: true, policy: { requirePasskeyRoles: ['super_admin'] } })
  })

  it('answers the gate refusal without saving', async () => {
    h.session = null
    vi.mocked(writeSignInPolicy).mockClear()
    expect((await PUT(req('PUT', {}))).status).toBe(401)
    expect(writeSignInPolicy).not.toHaveBeenCalled()
  })
})
