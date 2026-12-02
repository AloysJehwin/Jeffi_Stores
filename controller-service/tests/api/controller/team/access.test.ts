import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'administrator', sessionId: 's1' } as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@controller/lib/team-access/provisioning/reconcile', () => ({
  accessOverview: vi.fn(async () => ({ modes: [{ system: 'github', mode: 'dry_run' }], connectors: [], matrix: [], members: [{ id: 'm1', systems: [] }] })),
  reconcileMember: vi.fn(async (id: string) => (id === 'gone' ? null : { userId: id, email: 'm@x.test', systems: [], applied: { granted: 0, revoked: 0, failed: 0 } })),
  reconcileAll: vi.fn(async () => ({ members: 2, granted: 0, revoked: 0, failed: 0, planned: 2 })),
  retryGrant: vi.fn(async () => ({ userId: 'm1', email: 'm@x.test', systems: [], applied: { granted: 1, revoked: 0, failed: 0 } })),
}))
vi.mock('@controller/lib/team-access/provisioning/settings', () => ({ setMode: vi.fn(async () => [{ system: 'github', mode: 'live' }]) }))

import * as access from '@controller/app/api/(controller)/controller/team/access/route'
import * as reconcile from '@controller/app/api/(controller)/controller/team/access/reconcile/route'
import * as settings from '@controller/app/api/(controller)/controller/team/access/settings/route'
import * as retry from '@controller/app/api/(controller)/controller/team/access/grants/[id]/retry/route'
import { reconcileAll, reconcileMember, retryGrant } from '@controller/lib/team-access/provisioning/reconcile'
import { setMode } from '@controller/lib/team-access/provisioning/settings'
import { TeamError } from '@controller/lib/team-access/errors'

const req = (path: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://controller.localhost/api/controller/team/access${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@x.test', role: 'administrator', sessionId: 's1' }
})

describe('team access API', () => {
  it('shows the overview with what this member may do', async () => {
    const res = await access.GET(req(''))
    expect(h.scope).toBe('team:read')
    expect(await res.json()).toMatchObject({ members: [{ id: 'm1' }], canWrite: true, canSetMode: true })
  })

  it('a viewer of the team can read but not change modes', async () => {
    h.session = { userId: 'u2', email: 'v@x.test', role: 'manager', sessionId: 's2' }
    expect(await (await access.GET(req(''))).json()).toMatchObject({ canWrite: true, canSetMode: false })
  })

  it('refuses without a session', async () => {
    h.session = null
    expect((await access.GET(req(''))).status).toBe(401)
  })

  it('reconciles one member or everyone with team:write', async () => {
    expect(await (await reconcile.POST(req('/reconcile', 'POST', { userId: 'm1' }))).json()).toMatchObject({ result: { userId: 'm1' } })
    expect(h.scope).toBe('team:write')
    expect(vi.mocked(reconcileMember).mock.calls[0]).toEqual(['m1', expect.objectContaining({ trigger: 'manual', actor: h.session })])
    expect(await (await reconcile.POST(req('/reconcile', 'POST', {}))).json()).toEqual({ summary: { members: 2, granted: 0, revoked: 0, failed: 0, planned: 2 } })
    expect(vi.mocked(reconcileAll).mock.calls[0][0]).toBe('manual')
    expect((await reconcile.POST(req('/reconcile', 'POST', { userId: 'gone' }))).status).toBe(404)
    expect((await reconcile.POST(req('/reconcile', 'POST', { userId: 7 }))).status).toBe(400)
  })

  it('sets a mode and passes refusals through', async () => {
    expect(await (await settings.PATCH(req('/settings', 'PATCH', { system: 'github', mode: 'live' }))).json()).toEqual({ modes: [{ system: 'github', mode: 'live' }] })
    expect(h.scope).toBe('team:write')
    expect(vi.mocked(setMode).mock.calls[0].slice(1, 3)).toEqual(['github', 'live'])
    vi.mocked(setMode).mockRejectedValueOnce(new TeamError(403, 'Only an administrator changes how access is given.'))
    const res = await settings.PATCH(req('/settings', 'PATCH', { system: 'github', mode: 'live' }))
    expect(res.status).toBe(403)
  })

  it('retries a grant', async () => {
    const res = await retry.POST(req('/grants/g1/retry', 'POST'), { params: Promise.resolve({ id: 'g1' }) })
    expect(await res.json()).toMatchObject({ result: { applied: { granted: 1 } } })
    expect(vi.mocked(retryGrant).mock.calls[0][1]).toBe('g1')
    expect(h.scope).toBe('team:write')
  })
})
