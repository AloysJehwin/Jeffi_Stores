import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ users: new Map<string, any>(), sql: [] as { sql: string; p: any[] }[], presets: {} as Record<string, string[]> }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async (sql: string, p: any[] = []) => {
    h.sql.push({ sql, p })
    if (sql.startsWith('INSERT INTO controller_users')) h.users.set('new', { id: 'new', email: p[0], name: p[1], role: p[2], status: 'invited', owner: false })
    const u = h.users.get(p[0])
    if (u && sql.includes('SET scopes = $2')) u.scopes = p[1] ? JSON.parse(p[1]) : null
    if (u && sql.includes("status = 'suspended'")) u.status = 'suspended'
    if (u && sql.includes("status = 'active', suspended_at = NULL")) u.status = 'active'
    if (u && sql.includes("status = 'removed'")) u.status = 'removed'
    if (u && sql.includes("status = 'invited', invited_by")) Object.assign(u, { role: p[1], status: 'invited' })
    else if (u && sql.startsWith('UPDATE controller_users SET role = $2')) u.role = p[1]
    return { rowCount: 1, rows: [] }
  }),
  queryOne: vi.fn(async (sql: string, p: any[] = []) =>
    sql.includes("role = 'administrator' AND status = 'active'") ? { n: [...h.users.values()].filter(u => u.role === 'administrator' && u.status === 'active' && u.id !== p[0]).length } : null
  ),
  queryMany: vi.fn(async () => [...h.users.values()].filter(u => u.status === 'active' && u.access_expires_at && new Date(u.access_expires_at) <= new Date())),
}))
vi.mock('@/lib/controller-auth/users', async () => {
  const actual = await vi.importActual<typeof import('@/lib/controller-auth/users')>('@/lib/controller-auth/users')
  return {
    ...actual,
    getControllerUser: vi.fn(async (id: string) => (h.users.has(id) ? { ...h.users.get(id) } : null)),
    getControllerUserByEmail: vi.fn(async (e: string) => {
      const u = [...h.users.values()].find(x => x.email === e)
      return u ? { ...u } : null
    }),
  }
})
vi.mock('@/lib/controller-auth/sessions', () => ({ revokeAllControllerSessions: vi.fn(async () => 2) }))
vi.mock('@/lib/controller-auth/emails', () => ({ sendControllerInvite: vi.fn(), sendGithubLoginNotice: vi.fn(async () => undefined) }))
vi.mock('@controller/lib/team-access/github-login', () => ({ checkGithubLogin: vi.fn(async (_id: string, v: unknown) => (v ? String(v) : null)), saveGithubLogin: vi.fn() }))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn() }))
const certs = vi.hoisted(() => ({
  hasLiveCertificate: vi.fn(async () => false),
  issueMemberCertificate: vi.fn(async () => ({ serial: 'ab1', expiresAt: '2027-01-01T00:00:00.000Z', portalUrl: 'https://certificate.jeffi.test' })),
  revokeMemberCertificates: vi.fn(async () => 1),
}))
vi.mock('@controller/lib/team-access/certificates', () => certs)
vi.mock('@controller/lib/team-access/grants', () => ({ revokeAllGrantsFor: vi.fn(async () => 1) }))
vi.mock('@controller/lib/team-access/provisioning/reconcile', () => ({ reconcileSoon: vi.fn() }))
vi.mock('@controller/lib/team-access/roles', () => ({ loadRolePresets: vi.fn(async () => h.presets) }))
vi.mock('@controller/lib/team-access/dev-credentials/revoke', () => ({ revokeMemberDevices: vi.fn(async () => 0), sweepDevices: vi.fn(async () => 0) }))

import { expireDueMembers, inviteMember, reactivateMember, reissueCertificate, removeMember, resendInvite, revokeCertificate, setMemberGithubLogin, setMemberScopes, suspendMember, updateMember } from '@controller/lib/team-access/members'
import { sendControllerInvite, sendGithubLoginNotice } from '@/lib/controller-auth/emails'
import { saveGithubLogin } from '@controller/lib/team-access/github-login'
import { revokeAllControllerSessions } from '@/lib/controller-auth/sessions'
import { revokeAllGrantsFor } from '@controller/lib/team-access/grants'
import { reconcileSoon } from '@controller/lib/team-access/provisioning/reconcile'
import { controllerAudit } from '@/lib/controller-auth/audit'

const admin = { userId: 'a1', email: 'admin@jeffistores.in', role: 'administrator' as const }
const manager = { userId: 'm1', email: 'm@x.test', role: 'manager' as const }
const put = (u: Record<string, unknown>) => h.users.set(u.id as string, { name: null, owner: false, status: 'active', access_expires_at: null, ...u })

beforeEach(() => {
  h.users.clear()
  h.sql.length = 0
  h.presets = {}
  vi.clearAllMocks()
  put({ id: 'a1', email: 'admin@jeffistores.in', role: 'administrator', owner: true })
  put({ id: 'm1', email: 'm@x.test', role: 'manager' })
  put({ id: 'd1', email: 'd@x.test', role: 'developer' })
})

describe('controller members', () => {
  it('invites with a role below the inviter and emails the link', async () => {
    const u = await inviteMember(manager, { email: ' New@X.test ', role: 'support', name: 'New' })
    expect(u).toMatchObject({ email: 'new@x.test', role: 'support', status: 'invited' })
    expect(sendControllerInvite).toHaveBeenCalledWith(expect.objectContaining({ email: 'new@x.test', role: 'support', inviter: 'm@x.test', token: expect.any(String) }))
    // The token itself is never stored, only its hash.
    const token = vi.mocked(sendControllerInvite).mock.calls[0][0].token
    expect(JSON.stringify(h.sql)).not.toContain(token)
  })

  it('refuses roles at or above the inviter, bootstrap owners and existing members', async () => {
    await expect(inviteMember(manager, { email: 'x@x.test', role: 'manager' })).rejects.toMatchObject({ status: 403 })
    await expect(inviteMember({ userId: 'd1', email: 'd@x.test', role: 'developer' }, { email: 'x@x.test', role: 'viewer' })).rejects.toMatchObject({ status: 403 })
    await expect(inviteMember(admin, { email: 'admin@jeffistores.in', role: 'viewer' })).rejects.toMatchObject({ status: 409 })
    await expect(inviteMember(admin, { email: 'd@x.test', role: 'viewer' })).rejects.toMatchObject({ status: 409 })
    await expect(inviteMember(admin, { email: 'not-an-email', role: 'viewer' })).rejects.toMatchObject({ status: 400 })
  })

  it('re-invites a removed member from scratch', async () => {
    put({ id: 'r1', email: 'r@x.test', role: 'viewer', status: 'removed' })
    await inviteMember(admin, { email: 'r@x.test', role: 'developer' })
    expect(h.sql.some(q => q.sql.startsWith('DELETE FROM controller_passkeys'))).toBe(true)
    expect(h.users.get('r1')).toMatchObject({ status: 'invited', role: 'developer' })
  })

  it('lets higher roles manage lower ones only', async () => {
    await expect(suspendMember(manager, 'a1')).rejects.toMatchObject({ status: 403 })
    await expect(updateMember(admin, 'a1', { role: 'viewer' })).rejects.toMatchObject({ status: 403 })
    await expect(suspendMember(manager, 'm1')).rejects.toMatchObject({ status: 403 })
    await expect(updateMember(manager, 'd1', { role: 'manager' })).rejects.toMatchObject({ status: 403 })
    expect(await updateMember(manager, 'd1', { role: 'viewer' })).toBeTruthy()
    // The new role's cloud access follows.
    expect(reconcileSoon).toHaveBeenCalledWith('d1', 'role_changed', manager, undefined)
  })

  it('suspends with sign-out, reactivates, and offboards everything in one action', async () => {
    expect(await suspendMember(manager, 'd1')).toMatchObject({ status: 'suspended' })
    expect(revokeAllControllerSessions).toHaveBeenCalledWith('d1', 'suspended')
    // Suspension takes every cloud grant back; reactivation gives the role's access again.
    expect(revokeAllGrantsFor).toHaveBeenCalledWith('d1', manager, 'suspended', undefined)
    expect(await reactivateMember(manager, 'd1')).toMatchObject({ status: 'active' })
    expect(reconcileSoon).toHaveBeenCalledWith('d1', 'reactivated', manager, undefined)
    const out = await removeMember(manager, 'd1')
    expect(out).toMatchObject({ member: { status: 'removed' }, sessions: 2, grants: 1 })
    expect(revokeAllGrantsFor).toHaveBeenCalledWith('d1', manager, 'offboarded', undefined)
    await expect(removeMember(manager, 'd1')).rejects.toMatchObject({ status: 409 })
  })

  it('resends only pending invitations', async () => {
    await expect(resendInvite(admin, 'd1')).rejects.toMatchObject({ status: 409 })
    put({ id: 'i1', email: 'i@x.test', role: 'viewer', status: 'invited' })
    await resendInvite(admin, 'i1')
    expect(sendControllerInvite).toHaveBeenCalledTimes(1)
  })

  it('suspends members past their access end date, never a bootstrap owner', async () => {
    h.users.get('d1').access_expires_at = new Date(Date.now() - 1000).toISOString()
    h.users.get('a1').access_expires_at = new Date(Date.now() - 1000).toISOString()
    expect(await expireDueMembers()).toBe(2)
    expect(h.users.get('d1').status).toBe('suspended')
    expect(h.users.get('a1').status).toBe('active')
    expect(revokeAllGrantsFor).toHaveBeenCalledWith('d1', null, 'access_expired')
  })
})

describe('member certificates', () => {
  it('issues a certificate on invite and on resend, only when none is live', async () => {
    await inviteMember(manager, { email: 'new@x.test', role: 'support' })
    expect(certs.issueMemberCertificate).toHaveBeenCalledWith(expect.objectContaining({ email: 'new@x.test' }), 'm1')
    put({ id: 'i1', email: 'i@x.test', role: 'viewer', status: 'invited' })
    certs.hasLiveCertificate.mockResolvedValueOnce(true)
    await resendInvite(admin, 'i1')
    expect(certs.issueMemberCertificate).toHaveBeenCalledTimes(1)
    await resendInvite(admin, 'i1')
    expect(certs.issueMemberCertificate).toHaveBeenCalledTimes(2)
  })

  it('does not fail the invite when issuance fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    certs.issueMemberCertificate.mockRejectedValueOnce(new Error('openssl missing'))
    await expect(inviteMember(manager, { email: 'new@x.test', role: 'support' })).resolves.toMatchObject({ status: 'invited' })
    expect(sendControllerInvite).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('revokes certificates on suspend, remove and the access-end sweep', async () => {
    await suspendMember(manager, 'd1')
    expect(certs.revokeMemberCertificates).toHaveBeenLastCalledWith('d1', 'm1', 'suspended')
    await reactivateMember(manager, 'd1')
    expect(certs.issueMemberCertificate).toHaveBeenCalledTimes(1)
    await removeMember(manager, 'd1')
    expect(certs.revokeMemberCertificates).toHaveBeenLastCalledWith('d1', 'm1', 'removed')
    put({ id: 'e1', email: 'e@x.test', role: 'viewer', access_expires_at: new Date(Date.now() - 1000).toISOString() })
    await expireDueMembers()
    expect(certs.revokeMemberCertificates).toHaveBeenLastCalledWith('e1', null, 'access_expired')
  })

  it('re-issues on request, audited, and refuses removed members', async () => {
    expect(await reissueCertificate(manager, 'd1')).toEqual({ serial: 'ab1', expires_at: '2027-01-01T00:00:00.000Z', portal_url: 'https://certificate.jeffi.test' })
    expect(vi.mocked(controllerAudit).mock.calls.at(-1)![0]).toMatchObject({ action: 'member_certificate_issued' })
    put({ id: 'r1', email: 'r@x.test', role: 'viewer', status: 'removed' })
    await expect(reissueCertificate(manager, 'r1')).rejects.toMatchObject({ status: 409 })
    await expect(reissueCertificate({ userId: 'd1', email: 'd@x.test', role: 'developer' }, 'm1')).rejects.toMatchObject({ status: 403 })
  })

  it('reports a failed re-issue as an error the admin sees', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    certs.issueMemberCertificate.mockRejectedValueOnce(new Error('boom'))
    await expect(reissueCertificate(manager, 'd1')).rejects.toMatchObject({ status: 502 })
    err.mockRestore()
  })

  it('revokes on request, audited', async () => {
    expect(await revokeCertificate(manager, 'd1')).toEqual({ ok: true })
    expect(certs.revokeMemberCertificates).toHaveBeenCalledWith('d1', 'm1', 'revoked_by_admin')
    expect(vi.mocked(controllerAudit).mock.calls.at(-1)![0]).toMatchObject({ action: 'member_certificate_revoked' })
  })
})

describe('member scopes', () => {
  const actor = (scopes?: string[]) => ({ ...manager, ...(scopes ? { scopes: scopes as any } : {}) })

  it('stores custom scopes with before/after in the audit', async () => {
    const u = await setMemberScopes(manager, 'd1', ['overview:read', 'billing:write'])
    expect(u.scopes).toEqual(['overview:read', 'billing:read', 'billing:write', 'collab:read', 'collab:write'])
    expect(vi.mocked(controllerAudit).mock.calls[0][0]).toMatchObject({
      action: 'member_scopes_changed',
      metadata: { before: { custom: false }, after: { custom: true, scopes: ['overview:read', 'billing:read', 'billing:write', 'collab:read', 'collab:write'] } },
    })
  })

  it('reset stores NULL, and a set equal to the role stores NULL too', async () => {
    await setMemberScopes(manager, 'd1', ['overview:read'])
    expect((await setMemberScopes(manager, 'd1', null)).scopes).toBeNull()
    expect((await setMemberScopes(manager, 'd1', ['overview:read', 'infrastructure:read', 'tenants:read', 'devcreds:read', 'devcreds:write'])).scopes).toBeNull()
    // The Team hub is locked: a custom set keeps it.
    expect((await setMemberScopes(manager, 'd1', ['overview:read'])).scopes).toEqual(['overview:read', 'collab:read', 'collab:write'])
  })

  it('refuses scopes the editor does not hold, approving cloud access, bad input and administrators', async () => {
    await expect(setMemberScopes(actor(['team:write', 'overview:read']), 'd1', ['billing:read'])).rejects.toMatchObject({ status: 403 })
    await expect(setMemberScopes(manager, 'd1', ['access:approve'])).rejects.toMatchObject({ status: 403 })
    await expect(setMemberScopes(manager, 'd1', ['nonsense:read'])).rejects.toMatchObject({ status: 400 })
    await expect(setMemberScopes(admin, 'a1', [])).rejects.toMatchObject({ status: 403 })
    put({ id: 'a2', email: 'a2@x.test', role: 'administrator' })
    await expect(setMemberScopes(admin, 'a2', ['overview:read'])).rejects.toMatchObject({ status: 400 })
  })

  it('needs team:write and rank over the member', async () => {
    await expect(setMemberScopes(actor(['team:read']), 'd1', ['overview:read'])).rejects.toMatchObject({ status: 403 })
    await expect(setMemberScopes({ userId: 'd1', email: 'd@x.test', role: 'developer' }, 'm1', ['overview:read'])).rejects.toMatchObject({ status: 403 })
  })

  it('a role change drops custom scopes and may not give more than the editor holds', async () => {
    put({ id: 'v1', email: 'v@x.test', role: 'viewer', scopes: ['overview:read'] })
    await updateMember(manager, 'v1', { role: 'support' })
    expect(h.sql.at(-1)!.sql).toContain('scopes = ')
    await expect(updateMember(actor(['team:write', 'overview:read']), 'v1', { role: 'viewer' })).rejects.toMatchObject({ status: 403 })
  })

  it('follows edited role presets: the target’s own and the role being given', async () => {
    // A developer whose role was edited: a set equal to that preset stores nothing.
    put({ id: 'd2', email: 'd2@x.test', role: 'developer', scopes: null, preset: ['overview:read', 'billing:read'] })
    expect((await setMemberScopes(manager, 'd2', ['overview:read', 'billing:read'])).scopes).toBeNull()
    expect((await setMemberScopes(manager, 'd2', ['overview:read'])).scopes).toEqual(['overview:read', 'collab:read', 'collab:write'])
    // Support edited to approve cloud access: a manager (who can't) may no longer invite or move someone into it.
    h.presets = { support: ['overview:read', 'access:approve'] }
    await expect(inviteMember(manager, { email: 'x@x.test', role: 'support' })).rejects.toMatchObject({ status: 403 })
    await expect(updateMember(manager, 'd1', { role: 'support' })).rejects.toMatchObject({ status: 403 })
    expect((await inviteMember(admin, { email: 'x@x.test', role: 'support' })).role).toBe('support')
  })

  it('keeps at least one active administrator', async () => {
    put({ id: 'a2', email: 'a2@x.test', role: 'administrator' })
    const other = { userId: 'a2', email: 'a2@x.test', role: 'administrator' as const }
    put({ id: 'a3', email: 'a3@x.test', role: 'administrator' })
    // Others remain: allowed.
    await updateMember(other, 'a3', { role: 'manager' })
    expect(h.users.get('a3').role).toBe('manager')
    // The owner is the only other administrator and is suspended: a2 is the last active one.
    h.users.get('a1').status = 'suspended'
    put({ id: 'a4', email: 'a4@x.test', role: 'administrator' })
    h.users.get('a4').status = 'active'
    await suspendMember(other, 'a4')
    expect(h.users.get('a4').status).toBe('suspended')
    h.users.get('a2').status = 'suspended'
    h.users.get('a4').status = 'active'
    const last = { userId: 'a5', email: 'a5@x.test', role: 'administrator' as const }
    await expect(suspendMember(last, 'a4')).rejects.toMatchObject({ status: 409 })
    await expect(removeMember(last, 'a4')).rejects.toMatchObject({ status: 409 })
    await expect(updateMember(last, 'a4', { role: 'manager' })).rejects.toMatchObject({ status: 409 })
    expect(h.users.get('a4')).toMatchObject({ role: 'administrator', status: 'active' })
  })
})

describe('a member’s GitHub username, set for them', () => {
  it('saves, audits, tells the member and reconciles', async () => {
    await setMemberGithubLogin(manager, 'd1', 'octo-cat')
    expect(saveGithubLogin).toHaveBeenCalledWith('d1', 'octo-cat')
    expect(sendGithubLoginNotice).toHaveBeenCalledWith(expect.objectContaining({ email: 'd@x.test', login: 'octo-cat', by: manager.email }))
    expect(vi.mocked(controllerAudit).mock.calls.at(-1)![0]).toMatchObject({ action: 'member_github_changed', metadata: { after: { github_login: 'octo-cat' }, member_emailed: true } })
    expect(vi.mocked(reconcileSoon).mock.calls.at(-1)!.slice(0, 2)).toEqual(['d1', 'github_login'])
  })

  it('does nothing when unchanged, and needs team write over the member', async () => {
    put({ id: 'd2', email: 'd2@x.test', role: 'developer', github_login: 'same' })
    await setMemberGithubLogin(manager, 'd2', 'same')
    expect(saveGithubLogin).not.toHaveBeenCalled()
    await expect(setMemberGithubLogin(manager, 'm1', 'x')).rejects.toMatchObject({ status: 403 })
    await expect(setMemberGithubLogin({ userId: 'v1', email: 'v@x.test', role: 'viewer' }, 'd1', 'x')).rejects.toMatchObject({ status: 403 })
  })
})
