import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ user: null as any, grants: [] as any[] }))
vi.mock('@/lib/controller-auth/users', () => ({ getControllerUser: vi.fn(async () => h.user) }))
vi.mock('@controller/lib/team-access/grants', () => ({ listGrants: vi.fn(async () => h.grants) }))

import { githubNotice } from '@controller/lib/team-access/github-notice'

beforeEach(() => {
  vi.stubEnv('TEAM_GITHUB_ORG', 'jeffi')
  h.user = { id: 'u1', role: 'developer', status: 'active', owner: false, github_login: null }
  h.grants = []
})
afterEach(() => vi.unstubAllEnvs())

describe('githubNotice', () => {
  it('asks an active member without a username, never an owner', async () => {
    expect(await githubNotice('u1')).toEqual({ kind: 'no_login' })
    h.user.owner = true
    expect(await githubNotice('u1')).toBeNull()
  })

  it('lists invitations still to accept', async () => {
    h.user.github_login = 'octo'
    expect(await githubNotice('u1')).toBeNull()
    h.grants = [{ connector: 'github', state: 'active', external_ref: { login: 'octo', state: 'pending' } }]
    expect(await githubNotice('u1')).toEqual({ kind: 'invited', links: [{ label: 'jeffi organisation', href: 'https://github.com/orgs/jeffi/invitation' }] })
  })
})
