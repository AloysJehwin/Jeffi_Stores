import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  users: new Map<string, any>(),
  grants: new Map<string, any>(),
  seq: 0,
  modes: { github: 'live', azure: 'live', aws: 'live' } as Record<string, string>,
  calls: [] as string[],
  fail: new Set<string>(),
  status: {} as Record<string, any>,
  check: vi.fn(),
}))

const OPEN = ['requested', 'approved', 'active', 'revoking']
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async (sql: string, p: any[] = []) => {
    if (sql.includes('INSERT INTO access_grants')) {
      if ([...h.grants.values()].some(g => g.user_id === p[0] && g.connector === p[1] && g.target === p[2] && OPEN.includes(g.state))) return null
      const id = `00000000-0000-0000-0000-${String(++h.seq).padStart(12, '0')}`
      h.grants.set(id, { id, user_id: p[0], connector: p[1], target: p[2], state: 'approved', origin: 'role', attempts: 0, next_attempt_at: null, activated_at: null, external_ref: {}, error: null })
      return { id }
    }
    if (sql.includes("SET state = 'approved'")) {
      const g = h.grants.get(p[0])
      if (!g || g.state !== 'failed') return null
      Object.assign(g, { state: 'approved', error: null })
      return { id: g.id }
    }
    if (sql.startsWith('SELECT attempts')) return { attempts: h.grants.get(p[0])?.attempts ?? 0 }
    return null
  }),
  query: vi.fn(async (sql: string, p: any[] = []) => {
    const g = h.grants.get(p[0])
    if (g && sql.includes('SET attempts = 0, last_attempt_at')) Object.assign(g, { attempts: 0, next_attempt_at: null })
    else if (g && sql.includes('SET attempts = $2')) Object.assign(g, { attempts: p[1], next_attempt_at: p[2] })
    else if (g && sql.includes('SET attempts = 0, next_attempt_at = now()')) Object.assign(g, { attempts: 0, next_attempt_at: new Date(Date.now() - 1000).toISOString() })
    return { rowCount: g ? 1 : 0, rows: [] }
  }),
  queryMany: vi.fn(async () => [...h.users.values()].filter(u => u.status === 'active' && u.recent).map(u => ({ id: u.id }))),
}))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn() }))
vi.mock('@controller/lib/team-access/dev-credentials/revoke', () => ({ revokeMemberDevices: vi.fn(async () => 0), sweepDevices: vi.fn(async () => 0) }))
vi.mock('@/lib/controller-auth/users', () => ({
  getControllerUser: vi.fn(async (id: string) => h.users.get(id) ?? null),
  listControllerUsers: vi.fn(async () => [...h.users.values()]),
}))
vi.mock('@controller/lib/team-access/grants', () => {
  const view = (g: any) => g && { ...g, user_email: h.users.get(g.user_id)?.email, user_name: null }
  return {
    audit: vi.fn(),
    listGrants: vi.fn(async (f: { userId?: string } = {}) => [...h.grants.values()].filter(g => !f.userId || g.user_id === f.userId).map(view)),
    getGrant: vi.fn(async (id: string) => view(h.grants.get(id)) ?? null),
    member: vi.fn((u: any) => ({ id: u.id, email: u.email, name: u.name, githubLogin: u.github_login })),
    activateGrant: vi.fn(async (_a: unknown, g: any) => {
      h.calls.push(`grant ${g.connector} ${g.target}`)
      const row = h.grants.get(g.id)
      if (h.fail.has(g.target)) {
        Object.assign(row, { state: 'failed', error: `${g.target} broke` })
        return false
      }
      Object.assign(row, { state: 'active', activated_at: 'now', external_ref: { login: h.users.get(g.user_id)?.github_login } })
      return true
    }),
    revokeOne: vi.fn(async (_a: unknown, g: any, why: string) => {
      h.calls.push(`revoke ${g.connector} ${g.target} (${why})`)
      const row = h.grants.get(g.id)
      Object.assign(row, h.fail.has(`revoke ${g.target}`) ? { state: 'failed', error: 'no' } : { state: 'revoked' })
      return view(row)
    }),
  }
})
vi.mock('@controller/lib/team-access/connectors', () => ({
  connectorFor: (id: string) => ({ id, label: id, status: () => h.status[id], check: h.check }),
}))
vi.mock('@controller/lib/team-access/provisioning/certificates', () => ({
  certificatePlans: vi.fn(async (users: any[]) => new Map(users.map(u => [u.id, { state: 'downloaded', certificate: null, daysLeft: 300, action: null }]))),
}))
vi.mock('@controller/lib/team-access/provisioning/settings', () => ({
  readModes: vi.fn(async () => ({ ...h.modes })),
  listModes: vi.fn(async () => Object.entries(h.modes).map(([system, mode]) => ({ system, mode, updated_by_email: null, updated_at: null }))),
}))

import { accessOverview, reconcileAll, reconcileMember, reconcileNewlyActive, retryGrant } from '@controller/lib/team-access/provisioning/reconcile'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { TeamError } from '@controller/lib/team-access/errors'

const REPO = 'repo:AloysJehwin/Jeffi_Stores'
const st = (id: string, targets: string[]) => ({ id, label: id, configured: true, missing: [], targets: targets.map(t => ({ id: t, label: t })), setup: [], grants: '' })
const user = (p: any) => h.users.set(p.id, { email: `${p.id}@x.test`, name: null, role: 'developer', status: 'active', owner: false, github_login: 'octo', ...p })
const admin = { userId: 'a1', email: 'a@x.test', role: 'administrator' as const }
const held = (p: any) => {
  const id = `00000000-0000-0000-0000-${String(++h.seq).padStart(12, '0')}`
  h.grants.set(id, { id, state: 'active', origin: 'role', attempts: 0, next_attempt_at: null, activated_at: 'then', external_ref: { login: 'octo' }, error: null, ...p })
  return id
}

beforeEach(() => {
  vi.stubEnv('TEAM_GITHUB_ROOT_REPO', 'AloysJehwin/Jeffi_Stores')
  h.users.clear()
  h.grants.clear()
  h.calls.length = 0
  h.fail.clear()
  h.modes = { github: 'live', azure: 'live', aws: 'live' }
  h.status = {
    github: st('github', ['contributors', 'developers', REPO]),
    azure: st('azure', ['Reader@jeffi-prod-cin', 'Monitoring Reader@jeffi-prod-cin']),
    aws: st('aws', ['jeffi-developers', 'jeffi-readonly', 'jeffi-ops']),
  }
  vi.clearAllMocks()
})
afterEach(() => vi.unstubAllEnvs())

describe('reconcileMember', () => {
  it('gives a new developer their role’s access in every live system', async () => {
    user({ id: 'u1' })
    const r = (await reconcileMember('u1', { trigger: 'activated' }))!
    expect(r.applied).toEqual({ granted: 6, revoked: 0, failed: 0 })
    expect(h.calls).toEqual([
      'grant github developers',
      `grant github ${REPO}`,
      'grant azure Reader@jeffi-prod-cin',
      'grant azure Monitoring Reader@jeffi-prod-cin',
      'grant aws jeffi-developers',
      'grant aws jeffi-readonly',
    ])
    expect([...h.grants.values()].every(g => g.origin === 'role' && g.state === 'active')).toBe(true)
    expect(r.systems.map(s => s.state)).toEqual(['granted', 'granted', 'granted'])
    // Again: nothing left to do.
    expect((await reconcileMember('u1', { trigger: 'cron' }))!.applied).toEqual({ granted: 0, revoked: 0, failed: 0 })
  })

  it('in dry run only plans, and audits the plan unless the cron asked', async () => {
    h.modes = { github: 'dry_run', azure: 'off', aws: 'dry_run' }
    user({ id: 'u1' })
    const r = (await reconcileMember('u1', { trigger: 'manual', actor: admin }))!
    expect(h.calls).toEqual([])
    expect(h.grants.size).toBe(0)
    expect(r.systems.map(s => s.state)).toEqual(['planned', 'off', 'planned'])
    expect(vi.mocked(controllerAudit).mock.calls.map(c => c[0].action)).toEqual(['access_planned', 'access_planned'])
    vi.mocked(controllerAudit).mockClear()
    await reconcileMember('u1', { trigger: 'cron' })
    expect(controllerAudit).not.toHaveBeenCalled()
  })

  it('on a role change gives the new access before taking the old', async () => {
    user({ id: 'u1', role: 'viewer' })
    held({ user_id: 'u1', connector: 'github', target: 'developers' })
    held({ user_id: 'u1', connector: 'github', target: REPO })
    held({ user_id: 'u1', connector: 'aws', target: 'jeffi-developers' })
    held({ user_id: 'u1', connector: 'aws', target: 'jeffi-ops', origin: 'manual' })
    await reconcileMember('u1', { trigger: 'role_changed', actor: admin })
    expect(h.calls).toEqual(['grant github contributors', 'revoke github developers (role changed)', `revoke github ${REPO} (role changed)`, 'revoke aws jeffi-developers (role changed)'])
    // Manual grants stay with an active member.
    expect([...h.grants.values()].find(g => g.target === 'jeffi-ops').state).toBe('active')
  })

  it('takes everything back from a suspended member, manual grants too', async () => {
    user({ id: 'u1', status: 'suspended' })
    held({ user_id: 'u1', connector: 'azure', target: 'Reader@jeffi-prod-cin' })
    held({ user_id: 'u1', connector: 'aws', target: 'jeffi-ops', origin: 'manual' })
    const r = (await reconcileMember('u1', { trigger: 'suspended' }))!
    expect(r.applied).toEqual({ granted: 0, revoked: 2, failed: 0 })
    expect(h.calls).toEqual(['revoke azure Reader@jeffi-prod-cin (suspended)', 'revoke aws jeffi-ops (suspended)'])
  })

  it('never touches a bootstrap owner', async () => {
    user({ id: 'o1', owner: true, role: 'administrator' })
    held({ user_id: 'o1', connector: 'github', target: 'developers', origin: 'manual' })
    expect((await reconcileMember('o1', { trigger: 'manual' }))!.systems.every(s => s.state === 'skipped')).toBe(true)
    expect(h.calls).toEqual([])
  })

  it('records failures with backoff, and Retry forces another attempt', async () => {
    user({ id: 'u1', role: 'viewer' })
    h.fail.add('contributors')
    const r = (await reconcileMember('u1', { trigger: 'activated', systems: ['github'] }))!
    expect(r.applied).toEqual({ granted: 0, revoked: 0, failed: 1 })
    const g = [...h.grants.values()][0]
    expect(g).toMatchObject({ state: 'failed', attempts: 1, error: 'contributors broke' })
    expect(new Date(g.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 4 * 60_000)
    // Not due yet: the cron leaves it.
    await reconcileMember('u1', { trigger: 'cron' })
    expect(h.calls).toEqual(['grant github contributors'])
    h.fail.clear()
    const retried = (await retryGrant(admin, g.id))!
    expect(retried.applied).toEqual({ granted: 1, revoked: 0, failed: 0 })
    expect(h.grants.get(g.id)).toMatchObject({ state: 'active', attempts: 0, next_attempt_at: null })
  })

  it('Retry refuses what it can’t retry', async () => {
    user({ id: 'u1' })
    const ok = held({ user_id: 'u1', connector: 'github', target: 'developers' })
    const ts = held({ user_id: 'u1', connector: 'tailscale', target: 'tag:dev', state: 'failed' })
    await expect(retryGrant(admin, ok)).rejects.toMatchObject({ status: 409 })
    await expect(retryGrant(admin, ts)).rejects.toMatchObject({ status: 409 })
    await expect(retryGrant(admin, 'nope')).rejects.toBeInstanceOf(TeamError)
    await expect(retryGrant({ userId: 'v1', email: 'v@x.test', role: 'viewer' }, ok)).rejects.toMatchObject({ status: 403 })
  })

  it('runs one member at a time, so a double trigger never doubles a grant', async () => {
    user({ id: 'u1', role: 'support' })
    await Promise.all([reconcileMember('u1', { trigger: 'manual' }), reconcileMember('u1', { trigger: 'manual' })])
    expect(h.calls).toEqual(['grant github contributors'])
    expect(h.grants.size).toBe(1)
  })
})

describe('reconcileAll and the overview', () => {
  it('covers active members and anyone still holding a grant', async () => {
    user({ id: 'u1', role: 'support' })
    user({ id: 'u2', status: 'removed' })
    user({ id: 'u3', status: 'removed' })
    held({ user_id: 'u3', connector: 'aws', target: 'jeffi-readonly' })
    user({ id: 'u4', status: 'invited' })
    const sum = await reconcileAll('cron')
    expect(sum).toEqual({ members: 2, granted: 1, revoked: 1, failed: 0, planned: 0 })
  })

  it('reconciles members who just finished onboarding', async () => {
    user({ id: 'u1', role: 'support', recent: true })
    user({ id: 'u2', role: 'support' })
    reconcileNewlyActive()
    await vi.waitFor(() => expect(h.calls).toEqual(['grant github contributors']))
  })

  it('shows every member’s plan without calling anything', async () => {
    h.modes = { github: 'dry_run', azure: 'dry_run', aws: 'off' }
    user({ id: 'u1' })
    user({ id: 'u2', status: 'removed' })
    const o = await accessOverview()
    expect(o.members.map(m => m.id)).toEqual(['u1'])
    expect(o.members[0].systems.map(s => [s.system, s.state])).toEqual([['github', 'planned'], ['azure', 'planned'], ['aws', 'off']])
    expect(o.matrix.find(m => m.role === 'developer')!.systems.github).toEqual(['developers', REPO])
    expect(o.connectors.map(c => c.id)).toEqual(['github', 'azure', 'aws'])
    expect(o.members[0].certificate).toMatchObject({ state: 'downloaded', action: null })
    expect(h.calls).toEqual([])
  })
})

describe('reconcileMember: invitations', () => {
  const invite = () => held({ user_id: 'u1', connector: 'github', target: 'contributors', external_ref: { login: 'octo', state: 'pending' } })

  it('records an accepted invitation', async () => {
    user({ id: 'u1', role: 'viewer' })
    const id = invite()
    h.check.mockResolvedValue({ login: 'octo', state: 'active' })
    await reconcileMember('u1', { trigger: 'cron', systems: ['github'] })
    expect(h.check).toHaveBeenCalledWith(expect.objectContaining({ githubLogin: 'octo' }), 'contributors', { login: 'octo', state: 'pending' })
    const { query } = await import('@/lib/shared/db')
    expect(vi.mocked(query).mock.calls.some(c => String(c[0]).includes('SET external_ref = $2') && c[1]![0] === id)).toBe(true)
    expect(h.calls).toEqual([])
  })

  it('a gone invitation fails the grant and waits for Retry', async () => {
    user({ id: 'u1', role: 'viewer' })
    invite()
    h.check.mockResolvedValue(null)
    const r = (await reconcileMember('u1', { trigger: 'cron', systems: ['github'] }))!
    expect(r.applied.failed).toBe(1)
  })
})
