import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ grants: new Map<string, any>(), users: new Map<string, any>(), seq: 0, connector: { configured: true, grant: vi.fn(), revoke: vi.fn() } }))

// A tiny stand-in for access_grants: just the statements grants.ts sends.
vi.mock('@/lib/shared/db', () => {
  const view = (g: any) => g && { ...g, user_email: h.users.get(g.user_id)?.email, user_name: null, external_ref: g.external_ref ?? {} }
  const queryOne = vi.fn(async (sql: string, p: any[] = []) => {
    if (sql.includes('INSERT INTO access_grants')) {
      const dup = [...h.grants.values()].some(g => g.user_id === p[0] && g.connector === p[1] && g.target === p[2] && ['requested', 'approved', 'active', 'revoking'].includes(g.state))
      if (dup) throw Object.assign(new Error('dup'), { code: '23505' })
      const id = `00000000-0000-0000-0000-00000000000${++h.seq}`
      h.grants.set(id, { id, user_id: p[0], connector: p[1], target: p[2], state: 'requested', reason: p[3], expires_at: p[4], requested_by: p[5], activated_at: null })
      return { id }
    }
    if (sql.includes("SET state = 'approved'")) {
      const g = h.grants.get(p[0])
      if (!g || !['requested', 'failed'].includes(g.state)) return null
      Object.assign(g, { state: 'approved', approved_by: p[1] })
      return { id: g.id }
    }
    if (sql.includes("SET state = 'revoked'") && sql.includes("state = 'requested'")) {
      const g = h.grants.get(p[0])
      if (!g || g.state !== 'requested') return null
      Object.assign(g, { state: 'revoked', error: 'rejected' })
      return { id: g.id }
    }
    if (sql.includes('WHERE g.id = $1')) return view(h.grants.get(p[0])) ?? null
    return null
  })
  const query = vi.fn(async (sql: string, p: any[] = []) => {
    const g = h.grants.get(p[0])
    if (!g) return { rowCount: 0, rows: [] }
    if (sql.includes("state = 'active'")) Object.assign(g, { state: 'active', activated_at: 'now', external_ref: JSON.parse(p[1]) })
    else if (sql.includes("state = 'failed'")) Object.assign(g, { state: 'failed', error: p[1] })
    else if (sql.includes("state = 'revoking'")) Object.assign(g, { state: 'revoking' })
    else if (sql.includes("state = 'revoked'")) Object.assign(g, { state: 'revoked', error: null })
    return { rowCount: 1, rows: [] }
  })
  const queryMany = vi.fn(async (sql: string, p: any[] = []) => {
    if (sql.includes("WHERE state = 'active' AND expires_at")) return [...h.grants.values()].filter(g => g.state === 'active' && g.expires_at && new Date(g.expires_at) <= new Date()).map(g => ({ id: g.id }))
    if (sql.includes('WHERE g.user_id = $1')) return [...h.grants.values()].filter(g => g.user_id === p[0]).map(view)
    return [...h.grants.values()].map(view)
  })
  return { query, queryOne, queryMany }
})
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn() }))
vi.mock('@/lib/controller-auth/users', () => ({ getControllerUser: vi.fn(async (id: string) => h.users.get(id) ?? null) }))
vi.mock('@controller/lib/team-access/connectors', () => ({
  connectorFor: (id: string) =>
    id === 'aws'
      ? { id: 'aws', label: 'AWS', status: () => ({ configured: h.connector.configured, targets: [{ id: 'jeffi-developers' }] }), grant: h.connector.grant, revoke: h.connector.revoke }
      : null,
}))

import { approveGrant, expireDueGrants, rejectGrant, requestGrant, revokeAllGrantsFor, revokeGrant } from '@controller/lib/team-access/grants'
import { controllerAudit } from '@/lib/controller-auth/audit'

const admin = { userId: 'a1', email: 'a@x.test', role: 'administrator' as const }
const manager = { userId: 'm1', email: 'm@x.test', role: 'manager' as const }
const dev = { id: 'd1', email: 'd@x.test', name: null, role: 'developer', status: 'active', owner: false }

beforeEach(() => {
  h.grants.clear()
  h.users.clear()
  h.seq = 0
  h.connector.configured = true
  h.connector.grant.mockReset().mockResolvedValue({ userName: 'd@x.test' })
  h.connector.revoke.mockReset().mockResolvedValue(undefined)
  h.users.set('d1', { ...dev })
  vi.mocked(controllerAudit).mockClear()
})
afterEach(() => vi.useRealTimers())

describe('access grants', () => {
  it('requests only allowlisted targets for active members, once at a time', async () => {
    await expect(requestGrant(manager, { userId: 'd1', connector: 'gcp', target: 'x' })).rejects.toMatchObject({ status: 400 })
    await expect(requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'AdministratorAccess' })).rejects.toMatchObject({ status: 400 })
    h.users.get('d1').status = 'invited'
    await expect(requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })).rejects.toMatchObject({ status: 400 })
    h.users.get('d1').status = 'active'
    const g = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers', reason: 'on-call' })
    expect(g).toMatchObject({ state: 'requested', reason: 'on-call', requested_by: 'm1' })
    await expect(requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })).rejects.toMatchObject({ status: 409 })
    await expect(requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers', expiresAt: '2001-01-01' })).rejects.toMatchObject({ status: 400 })
  })

  it('keeps managers out of approvals, and a grant requested while its connector is not configured', async () => {
    const g = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })
    await expect(approveGrant(manager, g.id)).rejects.toMatchObject({ status: 403 })
    h.connector.configured = false
    await expect(approveGrant(admin, g.id)).rejects.toMatchObject({ status: 409 })
    expect(h.grants.get(g.id).state).toBe('requested')
    expect(h.connector.grant).not.toHaveBeenCalled()
  })

  it('approves into active, or failed when the connector errors (and can be retried)', async () => {
    const g = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })
    h.connector.grant.mockRejectedValueOnce(new Error('AccessDenied'))
    expect(await approveGrant(admin, g.id)).toMatchObject({ state: 'failed', error: 'AccessDenied' })
    expect(await approveGrant(admin, g.id)).toMatchObject({ state: 'active', external_ref: { userName: 'd@x.test' } })
    expect(h.connector.grant).toHaveBeenCalledWith({ id: 'd1', email: 'd@x.test', name: null }, 'jeffi-developers')
    expect(vi.mocked(controllerAudit).mock.calls.map(c => c[0].action)).toEqual(expect.arrayContaining(['grant_requested', 'grant_approved', 'grant_failed', 'grant_activated']))
  })

  it('rejects a request', async () => {
    const g = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })
    expect(await rejectGrant(admin, g.id)).toMatchObject({ state: 'revoked', error: 'rejected' })
    await expect(rejectGrant(admin, g.id)).rejects.toMatchObject({ status: 409 })
  })

  it('revokes through the connector, and marks a failed revoke', async () => {
    const g = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })
    await approveGrant(admin, g.id)
    h.connector.revoke.mockRejectedValueOnce(new Error('Throttled'))
    expect(await revokeGrant(manager, g.id)).toMatchObject({ state: 'failed', error: 'Throttled' })
    expect(await revokeGrant(manager, g.id)).toMatchObject({ state: 'revoked' })
    expect(h.connector.revoke).toHaveBeenLastCalledWith({ id: 'd1', email: 'd@x.test', name: null }, 'jeffi-developers', { userName: 'd@x.test' })
  })

  it('withdraws a grant that was never given without calling the connector', async () => {
    const g = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })
    expect(await revokeGrant(manager, g.id)).toMatchObject({ state: 'revoked' })
    expect(h.connector.revoke).not.toHaveBeenCalled()
  })

  it('a viewer can’t touch grants; offboarding and expiry revoke everything open', async () => {
    const g = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers', expiresAt: new Date(Date.now() + 86_400_000).toISOString() })
    await expect(revokeGrant({ userId: 'v1', email: 'v@x.test', role: 'viewer' }, g.id)).rejects.toMatchObject({ status: 403 })
    await approveGrant(admin, g.id)
    h.grants.get(g.id).expires_at = new Date(Date.now() - 1000).toISOString()
    expect(await expireDueGrants()).toEqual({ revoked: 1, failed: 0 })
    expect(h.grants.get(g.id).state).toBe('revoked')
    const g2 = await requestGrant(manager, { userId: 'd1', connector: 'aws', target: 'jeffi-developers' })
    expect(await revokeAllGrantsFor('d1', admin, 'offboarded')).toBe(1)
    expect(h.grants.get(g2.id).state).toBe('revoked')
  })
})
