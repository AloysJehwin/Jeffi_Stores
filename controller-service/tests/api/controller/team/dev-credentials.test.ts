import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: null as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@controller/lib/team-access/dev-credentials/catalog', () => ({
  listCatalog: vi.fn(async () => [{ set: 'app', credentials: [] }]),
  saveCredential: vi.fn(async () => ({ set: 'app', name: 'X_KEY', added: true })),
  deleteCredential: vi.fn(async () => ({ set: 'app', name: 'X_KEY' })),
  setCredentialRoles: vi.fn(async () => ({ set: 'app', name: 'X_KEY', roles: ['administrator'] })),
}))
vi.mock('@controller/lib/team-access/dev-credentials/devices', () => ({
  listDevices: vi.fn(async () => []),
  revokeDevice: vi.fn(async () => ({ revoked: true })),
  approvalView: vi.fn(async () => ({ code: 'BCDF-GHJK', machine: 'laptop', sets: [] })),
  decideLogin: vi.fn(async () => ({ approved: true, machine: 'laptop' })),
}))
vi.mock('@controller/lib/team-access/dev-credentials/vaults', () => ({ keyVaultConfigured: () => true }))

import * as list from '@controller/app/api/(controller)/controller/team/dev-credentials/route'
import * as one from '@controller/app/api/(controller)/controller/team/dev-credentials/[name]/route'
import * as teamDevice from '@controller/app/api/(controller)/controller/team/dev-devices/[id]/route'
import * as approve from '@controller/app/api/(controller)/controller/cli/approve/route'
import * as ownDevices from '@controller/app/api/(controller)/controller/cli/devices/route'
import * as ownDevice from '@controller/app/api/(controller)/controller/cli/devices/[id]/route'
import { deleteCredential, listCatalog, saveCredential, setCredentialRoles } from '@controller/lib/team-access/dev-credentials/catalog'
import { approvalView, decideLogin, listDevices, revokeDevice } from '@controller/lib/team-access/dev-credentials/devices'

const req = (path: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://controller.localhost/api/controller/${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const name = { params: Promise.resolve({ name: 'X_KEY' }) }
const id = { params: Promise.resolve({ id: 'd1' }) }
const as = (role: string) => ({ userId: 'u1', email: 'a@x.test', role, sessionId: 's1' })

beforeEach(() => {
  vi.stubEnv('TEAM_DEV_CREDENTIALS', 'on')
  h.session = as('administrator')
})
afterEach(() => vi.unstubAllEnvs())

describe('dev credentials API', () => {
  it('lists with devcreds:read; a manager sees every terminal', async () => {
    const body = await (await list.GET(req('team/dev-credentials'))).json()
    expect(h.scope).toBe('devcreds:read')
    expect(body).toMatchObject({ enabled: true, keyVault: true, canWrite: true, canManage: true, sets: [{ set: 'app' }] })
    expect(listDevices).toHaveBeenCalledWith(undefined)
  })

  it('a developer sees only their own terminals and cannot manage', async () => {
    h.session = as('developer')
    expect(await (await list.GET(req('team/dev-credentials'))).json()).toMatchObject({ canWrite: true, canManage: false })
    expect(listDevices).toHaveBeenCalledWith('u1')
  })

  it('reads no secret store while switched off, and refuses writes', async () => {
    vi.stubEnv('TEAM_DEV_CREDENTIALS', '')
    expect(await (await list.GET(req('team/dev-credentials'))).json()).toMatchObject({ enabled: false, sets: [] })
    expect(listCatalog).not.toHaveBeenCalled()
    expect((await list.POST(req('team/dev-credentials', 'POST', { set: 'app', name: 'X_KEY', value: 'v' }))).status).toBe(503)
    expect((await one.DELETE(req('team/dev-credentials/X_KEY?set=app', 'DELETE'), name)).status).toBe(503)
    expect((await one.PATCH(req('team/dev-credentials/X_KEY', 'PATCH', { set: 'app', roles: [] }), name)).status).toBe(503)
    expect(saveCredential).not.toHaveBeenCalled()
    expect(deleteCredential).not.toHaveBeenCalled()
    expect(setCredentialRoles).not.toHaveBeenCalled()
  })

  it('adds without echoing the value', async () => {
    const res = await list.POST(req('team/dev-credentials', 'POST', { set: 'app', name: 'X_KEY', value: 'sekret-value' }))
    expect(h.scope).toBe('devcreds:write')
    expect(await res.text()).not.toContain('sekret-value')
    expect(saveCredential).toHaveBeenCalled()
  })

  it('deletes and sets roles with devcreds:write', async () => {
    await one.DELETE(req('team/dev-credentials/X_KEY?set=app', 'DELETE'), name)
    expect(h.scope).toBe('devcreds:write')
    expect(deleteCredential).toHaveBeenCalledWith(expect.anything(), 'app', 'X_KEY', expect.anything())
    await one.PATCH(req('team/dev-credentials/X_KEY', 'PATCH', { set: 'app', roles: ['developer'] }), name)
    expect(setCredentialRoles).toHaveBeenCalledWith(expect.anything(), { set: 'app', name: 'X_KEY', roles: ['developer'] }, expect.anything())
  })

  it('lets only team:write sign out anyone’s terminal', async () => {
    await teamDevice.DELETE(req('team/dev-devices/d1', 'DELETE'), id)
    expect(h.scope).toBe('team:write')
    expect(revokeDevice).toHaveBeenCalledWith(expect.anything(), 'd1', null, expect.anything())
  })
})

describe('the member’s own terminals', () => {
  it('shows and answers a waiting sign-in for any signed-in member', async () => {
    await approve.GET(req('cli/approve?code=BCDF-GHJK'))
    expect(h.scope).toBe(null)
    expect(approvalView).toHaveBeenCalledWith(expect.anything(), 'BCDF-GHJK', null)
    await approve.POST(req('cli/approve', 'POST', { code: 'BCDF-GHJK', approve: true }))
    expect(decideLogin).toHaveBeenCalledWith(expect.anything(), { code: 'BCDF-GHJK', approve: true }, null, expect.anything())
  })

  it('refuses the approval while switched off, and without a session', async () => {
    vi.stubEnv('TEAM_DEV_CREDENTIALS', '')
    expect((await approve.GET(req('cli/approve?code=x'))).status).toBe(503)
    expect((await approve.POST(req('cli/approve', 'POST', { code: 'x', approve: true }))).status).toBe(503)
    h.session = null
    expect((await ownDevices.GET(req('cli/devices'))).status).toBe(401)
    expect(decideLogin).not.toHaveBeenCalled()
  })

  it('lists and signs out only the member’s own', async () => {
    await ownDevices.GET(req('cli/devices'))
    expect(listDevices).toHaveBeenCalledWith('u1')
    await ownDevice.DELETE(req('cli/devices/d1', 'DELETE'), id)
    expect(revokeDevice).toHaveBeenCalledWith(expect.anything(), 'd1', 'u1', expect.anything())
  })
})
