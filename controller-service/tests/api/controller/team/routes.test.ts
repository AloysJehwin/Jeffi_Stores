import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'administrator', sessionId: 's1' } as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@/lib/controller-auth/users', () => ({ listControllerUsers: vi.fn(async () => [{ id: 'm1' }]) }))
vi.mock('@controller/lib/team-access/members', () => ({
  inviteMember: vi.fn(async () => ({ id: 'new' })),
  resendInvite: vi.fn(async () => ({ id: 'm1', status: 'invited' })),
  suspendMember: vi.fn(async () => ({ id: 'm1', status: 'suspended' })),
  reactivateMember: vi.fn(async () => ({ id: 'm1', status: 'active' })),
  updateMember: vi.fn(async () => ({ id: 'm1', role: 'viewer' })),
  setMemberScopes: vi.fn(async () => ({ id: 'm1', scopes: null })),
  setMemberGithubLogin: vi.fn(async () => ({ id: 'm1', github_login: 'octo' })),
  removeMember: vi.fn(async () => ({ member: { id: 'm1' }, sessions: 2, grants: 1 })),
  reissueCertificate: vi.fn(async () => ({ serial: 'ab1', expires_at: '2027-01-01T00:00:00.000Z', portal_url: 'https://certificate.jeffi.test' })),
  revokeCertificate: vi.fn(async () => ({ ok: true })),
}))
vi.mock('@controller/lib/team-access/certificates', () => ({
  memberCertificates: vi.fn(async () => new Map([['m1', { serial: 'ab1', expires_at: '2027-01-01T00:00:00.000Z', revoked_at: null, downloaded: false }]])),
}))
vi.mock('@controller/lib/team-access/grants', () => ({
  listGrants: vi.fn(async () => [{ id: 'g1' }]),
  requestGrant: vi.fn(async () => ({ id: 'g2', state: 'requested' })),
  approveGrant: vi.fn(),
  rejectGrant: vi.fn(async () => ({ id: 'g1', state: 'revoked' })),
  revokeGrant: vi.fn(async () => ({ id: 'g1', state: 'revoked' })),
}))
vi.mock('@controller/lib/team-access/connectors', () => ({ connectorStatuses: () => [{ id: 'aws', configured: false }] }))
vi.mock('@controller/lib/team-access/roles', () => ({
  listRoles: vi.fn(async () => ({ canEdit: true, roles: [{ role: 'developer' }] })),
  setRoleScopes: vi.fn(async () => ({ canEdit: true, roles: [{ role: 'developer', edited: true }] })),
}))

import * as members from '@controller/app/api/(controller)/controller/team/members/route'
import * as member from '@controller/app/api/(controller)/controller/team/members/[id]/route'
import * as certificate from '@controller/app/api/(controller)/controller/team/members/[id]/certificate/route'
import * as grants from '@controller/app/api/(controller)/controller/team/grants/route'
import * as grant from '@controller/app/api/(controller)/controller/team/grants/[id]/route'
import * as connectors from '@controller/app/api/(controller)/controller/team/connectors/route'
import * as roles from '@controller/app/api/(controller)/controller/team/roles/route'
import * as role from '@controller/app/api/(controller)/controller/team/roles/[role]/route'
import { listRoles, setRoleScopes } from '@controller/lib/team-access/roles'
import { inviteMember, reissueCertificate, removeMember, revokeCertificate, setMemberScopes, suspendMember, updateMember } from '@controller/lib/team-access/members'
import { approveGrant, requestGrant } from '@controller/lib/team-access/grants'
import { TeamError } from '@controller/lib/team-access/errors'

const req = (path: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://controller.localhost/api/controller/team${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const id = { params: Promise.resolve({ id: 'm1' }) }

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@x.test', role: 'administrator', sessionId: 's1' }
})

describe('team members API', () => {
  it('lists members with the roles this member may give', async () => {
    const res = await members.GET(req('/members'))
    expect(h.scope).toBe('team:read')
    expect(await res.json()).toMatchObject({ members: [{ id: 'm1', certificate: { serial: 'ab1', revoked_at: null, downloaded: false } }], me: { id: 'u1', role: 'administrator' }, assignableRoles: expect.arrayContaining(['manager', 'viewer']) })
  })

  it('refuses without a session', async () => {
    h.session = null
    expect((await members.GET(req('/members'))).status).toBe(401)
  })

  it('invites with team:write', async () => {
    expect(await (await members.POST(req('/members', 'POST', { email: 'n@x.test', role: 'viewer' }))).json()).toEqual({ member: { id: 'new' } })
    expect(h.scope).toBe('team:write')
    expect(vi.mocked(inviteMember).mock.calls[0][1]).toEqual({ email: 'n@x.test', role: 'viewer' })
  })

  it('turns refusals into their status', async () => {
    vi.mocked(inviteMember).mockRejectedValueOnce(new TeamError(409, 'already a member'))
    const res = await members.POST(req('/members', 'POST', { email: 'n@x.test', role: 'viewer' }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'already a member' })
    vi.mocked(inviteMember).mockRejectedValueOnce(new Error('db down'))
    expect((await members.POST(req('/members', 'POST', {}))).status).toBe(500)
  })

  it('runs member actions and changes', async () => {
    await member.PATCH(req('/members/m1', 'PATCH', { action: 'suspend' }), id)
    expect(suspendMember).toHaveBeenCalled()
    await member.PATCH(req('/members/m1', 'PATCH', { role: 'viewer', name: 'N' }), id)
    expect(vi.mocked(updateMember).mock.calls[0][2]).toEqual({ role: 'viewer', name: 'N', accessExpiresAt: undefined })
    expect((await member.PATCH(req('/members/m1', 'PATCH', { action: 'explode' }), id)).status).toBe(400)
    expect(await (await member.DELETE(req('/members/m1', 'DELETE'), id)).json()).toEqual({ member: { id: 'm1' }, sessions: 2, grants: 1 })
    expect(vi.mocked(removeMember).mock.calls[0][1]).toBe('m1')
  })

  it('sets and resets custom scopes', async () => {
    await member.PATCH(req('/members/m1', 'PATCH', { scopes: ['billing:read'] }), id)
    expect(vi.mocked(setMemberScopes).mock.calls[0].slice(1, 3)).toEqual(['m1', ['billing:read']])
    await member.PATCH(req('/members/m1', 'PATCH', { scopes: null }), id)
    expect(vi.mocked(setMemberScopes).mock.calls[1][2]).toBeNull()
    expect(h.scope).toBe('team:write')
  })

  it('resends and reactivates', async () => {
    expect(await (await member.PATCH(req('/members/m1', 'PATCH', { action: 'resend' }), id)).json()).toMatchObject({ member: { status: 'invited' } })
    expect(await (await member.PATCH(req('/members/m1', 'PATCH', { action: 'reactivate' }), id)).json()).toMatchObject({ member: { status: 'active' } })
  })
})

describe('member certificate API', () => {
  it('re-issues with team:write and returns the portal link', async () => {
    const res = await certificate.POST(req('/members/m1/certificate', 'POST'), id)
    expect(h.scope).toBe('team:write')
    expect(await res.json()).toEqual({ serial: 'ab1', expires_at: '2027-01-01T00:00:00.000Z', portal_url: 'https://certificate.jeffi.test' })
    expect(vi.mocked(reissueCertificate).mock.calls[0][1]).toBe('m1')
  })

  it('revokes with team:write', async () => {
    expect(await (await certificate.DELETE(req('/members/m1/certificate', 'DELETE'), id)).json()).toEqual({ ok: true })
    expect(h.scope).toBe('team:write')
    expect(vi.mocked(revokeCertificate).mock.calls[0][1]).toBe('m1')
  })

  it('refuses without a session, and turns refusals (scope, removed member) into their status', async () => {
    h.session = null
    expect((await certificate.POST(req('/members/m1/certificate', 'POST'), id)).status).toBe(401)
    expect((await certificate.DELETE(req('/members/m1/certificate', 'DELETE'), id)).status).toBe(401)
    h.session = { userId: 'u1', email: 'a@x.test', role: 'viewer', sessionId: 's1' }
    vi.mocked(reissueCertificate).mockRejectedValueOnce(new TeamError(403, 'Your role can’t change the team.'))
    expect((await certificate.POST(req('/members/m1/certificate', 'POST'), id)).status).toBe(403)
    vi.mocked(reissueCertificate).mockRejectedValueOnce(new TeamError(409, 'A removed member can’t have a certificate.'))
    const res = await certificate.POST(req('/members/m1/certificate', 'POST'), id)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'A removed member can’t have a certificate.' })
  })
})

describe('access grants API', () => {
  it('lists grants with connector states', async () => {
    expect(await (await grants.GET(req('/grants'))).json()).toEqual({ grants: [{ id: 'g1' }], connectors: [{ id: 'aws', configured: false }], canApprove: true })
    h.session = { ...h.session, role: 'manager' }
    expect(await (await grants.GET(req('/grants'))).json()).toMatchObject({ canApprove: false })
  })

  it('requests, approves, rejects and revokes', async () => {
    await grants.POST(req('/grants', 'POST', { userId: 'm1', connector: 'aws', target: 'jeffi-developers' }))
    expect(vi.mocked(requestGrant).mock.calls[0][1]).toMatchObject({ connector: 'aws' })
    vi.mocked(approveGrant).mockRejectedValueOnce(new TeamError(409, 'AWS is not configured yet'))
    const g = { params: Promise.resolve({ id: 'g1' }) }
    expect((await grant.PATCH(req('/grants/g1', 'PATCH', { action: 'approve' }), g)).status).toBe(409)
    expect(await (await grant.PATCH(req('/grants/g1', 'PATCH', { action: 'reject' }), g)).json()).toMatchObject({ grant: { state: 'revoked' } })
    expect(await (await grant.PATCH(req('/grants/g1', 'PATCH', { action: 'revoke' }), g)).json()).toMatchObject({ grant: { state: 'revoked' } })
    expect((await grant.PATCH(req('/grants/g1', 'PATCH', { action: 'nope' }), g)).status).toBe(400)
  })

  it('reports connectors', async () => {
    expect(await (await connectors.GET(req('/connectors'))).json()).toEqual({ connectors: [{ id: 'aws', configured: false }] })
  })
})

describe('roles API', () => {
  const dev = { params: Promise.resolve({ role: 'developer' }) }

  it('lists roles with team:read', async () => {
    expect(await (await roles.GET(req('/roles'))).json()).toEqual({ canEdit: true, roles: [{ role: 'developer' }] })
    expect(h.scope).toBe('team:read')
    expect(vi.mocked(listRoles).mock.calls[0][0]).toMatchObject({ userId: 'u1' })
  })

  it('edits and resets a role with team:write', async () => {
    const res = await role.PATCH(req('/roles/developer', 'PATCH', { scopes: ['overview:read'] }), dev)
    expect(h.scope).toBe('team:write')
    expect(await res.json()).toMatchObject({ roles: [{ role: 'developer', edited: true }] })
    expect(vi.mocked(setRoleScopes).mock.calls[0].slice(1, 3)).toEqual(['developer', ['overview:read']])
    await role.PATCH(req('/roles/developer', 'PATCH', { scopes: null }), dev)
    expect(vi.mocked(setRoleScopes).mock.calls[1][2]).toBeNull()
  })

  it('needs scopes, and turns refusals into their status', async () => {
    expect((await role.PATCH(req('/roles/developer', 'PATCH', { name: 'x' }), dev)).status).toBe(400)
    vi.mocked(setRoleScopes).mockRejectedValueOnce(new TeamError(403, 'Only an administrator can edit roles.'))
    const res = await role.PATCH(req('/roles/developer', 'PATCH', { scopes: [] }), dev)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Only an administrator can edit roles.' })
    h.session = null
    expect((await roles.GET(req('/roles'))).status).toBe(401)
  })
})

describe('team members API: GitHub username', () => {
  it('PATCH { githubLogin } sets it, with team:write', async () => {
    expect(await (await member.PATCH(req('/members/m1', 'PATCH', { githubLogin: 'octo' }), id)).json()).toEqual({ member: { id: 'm1', github_login: 'octo' } })
    expect(h.scope).toBe('team:write')
  })
})
