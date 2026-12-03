import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { planSystem, nextAttemptAt, MAX_ATTEMPTS, type PlanMember } from '@controller/lib/team-access/provisioning/plan'
import { ROLE_ACCESS, roleTargets } from '@controller/lib/team-access/provisioning/matrix'
import type { AccessGrant } from '@controller/lib/team-access/grants'
import type { ConnectorStatus } from '@controller/lib/team-access/connectors/types'

const NOW = Date.parse('2026-12-02T10:00:00Z')
const REPO = 'repo:AloysJehwin/Jeffi_Stores'

const status = (id: 'github' | 'azure' | 'aws', targets: string[], configured = true): ConnectorStatus => ({
  id,
  label: id,
  configured,
  missing: configured ? [] : ['X'],
  targets: targets.map(t => ({ id: t, label: t })),
  setup: [],
  grants: '',
})
const GH = status('github', ['contributors', 'developers', REPO])
const AZ = status('azure', ['Reader@jeffi-prod-cin', 'Monitoring Reader@jeffi-prod-cin'])
const AWS = status('aws', ['jeffi-developers', 'jeffi-readonly', 'jeffi-ops'])

const dev: PlanMember = { id: 'u1', email: 'dev@x.test', role: 'developer', status: 'active', owner: false, github_login: 'octo' }
let seq = 0
const g = (p: Partial<AccessGrant>): AccessGrant =>
  ({ id: `g${++seq}`, user_id: 'u1', user_email: 'dev@x.test', user_name: null, connector: 'github', target: 'developers', state: 'active', reason: null, expires_at: null, requested_by: null, requested_by_email: null, approved_by: null, approved_by_email: null, approved_at: null, activated_at: '2026-12-01T00:00:00Z', revoked_at: null, external_ref: { login: 'octo' }, error: null, created_at: '2026-12-01T00:00:00Z', origin: 'role', attempts: 0, next_attempt_at: null, ...p }) as AccessGrant

beforeEach(() => vi.stubEnv('TEAM_GITHUB_ROOT_REPO', 'AloysJehwin/Jeffi_Stores'))
afterEach(() => vi.unstubAllEnvs())

describe('role matrix', () => {
  it('never gives admin-level targets', () => {
    const all = Object.values(ROLE_ACCESS).flatMap(r => Object.values(r).flat())
    expect(all.filter(t => /owner|admin|maintainer|Key Vault|Access Administrator/i.test(t) || /^Contributor@/.test(t))).toEqual([])
  })

  it('resolves the root repo, or reports it unresolved', () => {
    expect(roleTargets('developer', 'github')).toEqual({ targets: ['developers', REPO], unresolved: [] })
    expect(roleTargets('viewer', 'github').targets).toEqual(['contributors'])
    vi.stubEnv('TEAM_GITHUB_ROOT_REPO', '')
    expect(roleTargets('manager', 'github')).toEqual({ targets: ['developers'], unresolved: ['the root repo'] })
  })
})

describe('planSystem', () => {
  it('a new developer: everything to give; dry run plans, live is pending', () => {
    const p = planSystem(dev, 'github', [], GH, 'dry_run', { now: NOW })
    expect(p).toMatchObject({ state: 'planned', grant: ['developers', REPO], revoke: [], retry: [], replace: [] })
    expect(planSystem(dev, 'aws', [], AWS, 'live', { now: NOW })).toMatchObject({ state: 'pending', grant: ['jeffi-developers', 'jeffi-readonly'] })
    expect(planSystem({ ...dev, role: 'finance' }, 'azure', [], AZ, 'live', { now: NOW })).toMatchObject({ state: 'none', grant: [] })
  })

  it('held access is granted; mode off shows off', () => {
    const held = [g({}), g({ target: REPO })]
    expect(planSystem(dev, 'github', held, GH, 'live', { now: NOW })).toMatchObject({ state: 'granted', grant: [], revoke: [] })
    expect(planSystem(dev, 'github', held, GH, 'off', { now: NOW }).state).toBe('off')
  })

  it('never touches a bootstrap owner', () => {
    const p = planSystem({ ...dev, owner: true }, 'github', [g({})], GH, 'live', { now: NOW })
    expect(p).toMatchObject({ state: 'skipped', grant: [], revoke: [], items: [{ status: 'extra' }] })
  })

  it('a role change takes back what the new role does not give, keeping manual grants', () => {
    const viewer = { ...dev, role: 'viewer' }
    const manual = g({ target: 'developers', origin: 'manual' })
    const p = planSystem(viewer, 'github', [g({ target: REPO }), manual], GH, 'live', { now: NOW })
    expect(p.grant).toEqual(['contributors'])
    expect(p.revoke).toEqual([expect.any(String)])
    expect(p.items.find(i => i.target === 'developers')).toMatchObject({ status: 'extra', origin: 'manual' })
  })

  it('a member who is not active loses every grant, manual ones too', () => {
    const grants = [g({ connector: 'aws', target: 'jeffi-readonly' }), g({ connector: 'aws', target: 'jeffi-ops', origin: 'manual' }), g({ connector: 'aws', target: 'jeffi-developers', state: 'requested', activated_at: null })]
    for (const st of ['suspended', 'removed', 'invited']) {
      const p = planSystem({ ...dev, status: st }, 'aws', grants, AWS, 'live', { now: NOW })
      expect(p.grant).toEqual([])
      expect(p.revoke).toHaveLength(3)
    }
  })

  it('blocks what it cannot give, with the reason', () => {
    expect(planSystem({ ...dev, github_login: null }, 'github', [], GH, 'live', { now: NOW }).items.map(i => [i.status, i.reason])).toEqual([
      ['blocked', 'No GitHub username on their profile.'],
      ['blocked', 'No GitHub username on their profile.'],
    ])
    const az = planSystem(dev, 'azure', [], status('azure', ['Reader@jeffi-prod-cin']), 'live', { now: NOW })
    expect(az).toMatchObject({ grant: ['Reader@jeffi-prod-cin'], items: [{ status: 'to_grant' }, { status: 'blocked', reason: 'Not on the Azure allowlist.' }] })
    expect(planSystem(dev, 'aws', [], status('aws', [], false), 'live', { now: NOW })).toMatchObject({ state: 'blocked', grant: [] })
    vi.stubEnv('TEAM_GITHUB_ROOT_REPO', '')
    expect(planSystem(dev, 'github', [g({})], GH, 'live', { now: NOW })).toMatchObject({ state: 'blocked', items: [{ status: 'blocked', target: 'the root repo' }, { status: 'granted' }] })
  })

  it('retries failed role grants on their backoff, at once when forced', () => {
    const later = g({ target: 'developers', state: 'failed', activated_at: null, attempts: 1, next_attempt_at: new Date(NOW + 60_000).toISOString(), error: 'GitHub 502' })
    const p = planSystem(dev, 'github', [later, g({ target: REPO })], GH, 'live', { now: NOW })
    expect(p).toMatchObject({ state: 'failed', error: 'GitHub 502', retry: [], grant: [] })
    expect(p.items[0]).toMatchObject({ status: 'waiting', attempts: 1 })
    expect(planSystem(dev, 'github', [later], GH, 'live', { now: NOW + 120_000 }).retry).toEqual([later.id])
    expect(planSystem(dev, 'github', [later], GH, 'live', { now: NOW, force: true }).retry).toEqual([later.id])
    const spent = g({ target: 'developers', state: 'failed', activated_at: null, attempts: MAX_ATTEMPTS, next_attempt_at: null })
    expect(planSystem(dev, 'github', [spent], GH, 'live', { now: NOW }).items[0]).toMatchObject({ status: 'waiting', reason: 'Retries used up: press Retry.' })
    const outside = g({ target: 'developers', state: 'failed', activated_at: null, attempts: 0, next_attempt_at: null })
    expect(planSystem(dev, 'github', [outside], GH, 'live', { now: NOW }).retry).toEqual([outside.id])
  })

  it('a changed GitHub username re-gives the access; a removed one takes it back', () => {
    const held = g({ external_ref: { login: 'old-name' } })
    expect(planSystem(dev, 'github', [held, g({ target: REPO })], GH, 'live', { now: NOW })).toMatchObject({ replace: [held.id], revoke: [] })
    expect(planSystem({ ...dev, github_login: 'OCTO' }, 'github', [g({}), g({ target: REPO })], GH, 'live', { now: NOW }).replace).toEqual([])
    const p = planSystem({ ...dev, github_login: null }, 'github', [held], GH, 'live', { now: NOW })
    expect(p.revoke).toEqual([held.id])
  })

  it('backs off 5 min, 15 min, 1 h, 4 h, 12 h, then waits for Retry', () => {
    expect(nextAttemptAt(1, NOW)).toBe(new Date(NOW + 5 * 60_000).toISOString())
    expect(nextAttemptAt(4, NOW)).toBe(new Date(NOW + 240 * 60_000).toISOString())
    expect(nextAttemptAt(MAX_ATTEMPTS, NOW)).toBeNull()
  })
})

describe('GitHub invitations, stale usernames and role teams', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('a grant not accepted yet is pending, with what to do', () => {
    vi.stubEnv('TEAM_GITHUB_ROOT_REPO', 'AloysJehwin/Jeffi_Stores')
    const team = g({ external_ref: { login: 'octo', state: 'pending' } })
    const repo = g({ target: REPO, external_ref: { login: 'octo', repo: 'AloysJehwin/Jeffi_Stores', invitationId: 7 } })
    const p = planSystem(dev, 'github', [team, repo], GH, 'live', { now: NOW })
    expect(p).toMatchObject({ state: 'pending', check: [team.id, repo.id], grant: [] })
    expect(p.items.map(i => i.status)).toEqual(['invited', 'invited'])
    expect(p.items[1].reason).toContain('github.com/AloysJehwin/Jeffi_Stores/invitations')
  })

  it('a failed take-back of an old username is not turned into a grant on the same row', () => {
    const stuck = g({ state: 'failed', external_ref: { login: 'old-name' }, attempts: 0, next_attempt_at: null })
    expect(planSystem(dev, 'github', [stuck], GH, 'live', { now: NOW })).toMatchObject({ replace: [stuck.id], retry: [] })
  })

  it('TEAM_GITHUB_ROLE_TEAMS moves a role to another allowlisted team, never off the allowlist', () => {
    vi.stubEnv('TEAM_GITHUB_ROOT_REPO', 'AloysJehwin/Jeffi_Stores')
    vi.stubEnv('TEAM_GITHUB_ROLE_TEAMS', 'manager:contributors, viewer:none, developer:org-admins')
    expect(roleTargets('manager', 'github').targets).toEqual(['contributors', REPO])
    expect(roleTargets('viewer', 'github').targets).toEqual([])
    expect(roleTargets('developer', 'github').targets).toEqual(['developers', REPO])
  })
})
