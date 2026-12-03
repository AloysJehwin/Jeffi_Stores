import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import crypto from 'crypto'
import { decodeJwt } from 'jose'
import { githubConnector, githubTeams } from '@controller/lib/team-access/connectors/github'

const pem = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string

const h = { calls: [] as { method: string; path: string; auth: string; body: any }[], members: new Map<string, string>(), teams: new Map<string, Set<string>>() }
const m = { id: 'u1', email: 'dev@jeffi.test', name: 'Dev', githubLogin: 'octo-cat' }

function fetchMock(url: string, init: any) {
  const path = url.replace('https://api.github.com', '')
  const method = init.method as string
  h.calls.push({ method, path, auth: init.headers.Authorization, body: init.body ? JSON.parse(init.body) : undefined })
  const json = (status: number, data: any = {}) => ({ ok: status < 400, status, json: async () => data })
  let r: RegExpMatchArray | null
  if (method === 'GET' && path === '/orgs/jeffi/installation') return json(200, { id: 77 })
  if (method === 'POST' && path === '/app/installations/77/access_tokens') return json(201, { token: 'ghs_install' })
  if ((r = path.match(/^\/orgs\/jeffi\/memberships\/([^/]+)$/))) {
    const role = h.members.get(r[1])
    if (method === 'GET') return role ? json(200, { role }) : json(404, { message: 'Not Found' })
    if (method === 'DELETE') return (h.members.delete(r[1]), json(204))
  }
  if ((r = path.match(/^\/orgs\/jeffi\/teams\/([^/]+)\/memberships\/([^/]+)$/))) {
    const set = h.teams.get(r[1]) ?? h.teams.set(r[1], new Set()).get(r[1])!
    if (method === 'GET') return set.has(r[2]) ? json(200, { state: 'active' }) : json(404, { message: 'Not Found' })
    if (method === 'PUT') return (set.add(r[2]), json(200, { state: h.members.has(r[2]) ? 'active' : 'pending' }))
    if (method === 'DELETE') return (set.delete(r[2]), json(204))
  }
  return json(500, { message: 'unrouted' })
}

const configure = () => {
  vi.stubEnv('TEAM_GITHUB_APP_ID', '12345')
  vi.stubEnv('TEAM_GITHUB_PRIVATE_KEY', pem.replace(/\n/g, '\\n'))
  vi.stubEnv('TEAM_GITHUB_ORG', 'jeffi')
  vi.stubEnv('TEAM_ACCESS_LIVE', '1')
}

beforeEach(() => {
  h.calls.length = 0
  h.members.clear()
  h.teams.clear()
  vi.stubGlobal('fetch', vi.fn(async (u: string, i: any) => fetchMock(u, i)))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('GitHub connector', () => {
  it('reports what is missing and drops admin-level teams', () => {
    vi.stubEnv('TEAM_GITHUB_TEAMS', 'developers,org-admins,Maintainers,security-team,qa')
    const s = githubConnector.status()
    expect(s.configured).toBe(false)
    expect(s.missing).toEqual(['TEAM_GITHUB_APP_ID', 'TEAM_GITHUB_PRIVATE_KEY', 'TEAM_GITHUB_ORG'])
    expect(githubTeams()).toEqual(['developers', 'qa'])
    expect(s.targets.map(t => t.id)).toEqual(['developers', 'qa'])
    vi.stubEnv('TEAM_GITHUB_TEAMS', '')
    expect(githubTeams()).toEqual(['contributors', 'developers'])
    configure()
    expect(githubConnector.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('guards: not configured, off outside production, off-list team', async () => {
    await expect(githubConnector.grant(m, 'developers')).rejects.toThrow(/not configured/)
    configure()
    vi.stubEnv('TEAM_ACCESS_LIVE', '')
    await expect(githubConnector.grant(m, 'developers')).rejects.toThrow(/outside production/)
    vi.stubEnv('TEAM_ACCESS_LIVE', '1')
    await expect(githubConnector.grant(m, 'admins')).rejects.toThrow(/allowlisted/)
    expect(h.calls).toHaveLength(0)
  })

  it('refuses a grant without a valid GitHub username', async () => {
    configure()
    await expect(githubConnector.grant({ ...m, githubLogin: null }, 'developers')).rejects.toThrow('Add dev@jeffi.test’s GitHub username on their profile first.')
    await expect(githubConnector.grant({ ...m, githubLogin: 'bad--name' }, 'developers')).rejects.toThrow(/GitHub username/)
    expect(h.calls).toHaveLength(0)
  })

  it('invites a non-member and signs as the app with only the members permission', async () => {
    configure()
    const ref = await githubConnector.grant(m, 'developers')
    expect(ref).toEqual({ login: 'octo-cat', team: 'developers', addedToOrg: true, state: 'pending' })
    const inst = h.calls.find(c => c.path === '/orgs/jeffi/installation')!
    const claims = decodeJwt(inst.auth.replace('Bearer ', ''))
    expect(claims.iss).toBe('12345')
    expect(claims.exp! - claims.iat!).toBe(600)
    expect(h.calls.find(c => c.path.endsWith('/access_tokens'))!.body).toEqual({ permissions: { members: 'write' } })
    expect(h.calls.find(c => c.method === 'PUT')).toMatchObject({ auth: 'Bearer ghs_install', body: { role: 'member' } })
  })

  it('adds an existing org member without flagging an org add', async () => {
    configure()
    h.members.set('octo-cat', 'member')
    expect(await githubConnector.grant(m, 'developers')).toEqual({ login: 'octo-cat', team: 'developers', addedToOrg: false, state: 'active' })
  })

  it('throws GitHub errors without leaking the token', async () => {
    configure()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ message: 'Resource not accessible' }) })))
    const err = await githubConnector.grant(m, 'developers').catch(e => e as Error)
    expect(err.message).toBe('GitHub GET /orgs/jeffi/installation failed (403): Resource not accessible')
  })

  it('revoke removes the team, then the org membership only when the grant added it and no team is left', async () => {
    configure()
    vi.stubEnv('TEAM_GITHUB_TEAMS', 'developers,qa')
    await githubConnector.grant(m, 'developers')
    await githubConnector.grant(m, 'qa')
    h.members.set('octo-cat', 'member')
    const ref = { login: 'octo-cat', team: 'developers', addedToOrg: true }
    await githubConnector.revoke(m, 'developers', ref)
    expect(h.members.has('octo-cat')).toBe(true)
    await githubConnector.revoke(m, 'qa', ref)
    expect(h.members.has('octo-cat')).toBe(false)
  })

  it('revoke leaves org membership alone when the grant did not add it', async () => {
    configure()
    h.members.set('octo-cat', 'member')
    await githubConnector.grant(m, 'developers')
    await githubConnector.revoke(m, 'developers', { login: 'octo-cat', addedToOrg: false })
    expect(h.members.has('octo-cat')).toBe(true)
    expect(h.calls.some(c => c.method === 'DELETE' && c.path === '/orgs/jeffi/memberships/octo-cat')).toBe(false)
  })

  it('never removes an org admin, and a missing login is a no-op', async () => {
    configure()
    h.members.set('octo-cat', 'admin')
    await githubConnector.revoke(m, 'developers', { login: 'octo-cat', addedToOrg: true })
    expect(h.members.get('octo-cat')).toBe('admin')
    h.calls.length = 0
    await expect(githubConnector.revoke({ ...m, githubLogin: null }, 'developers', {})).resolves.toBeUndefined()
    expect(h.calls).toHaveLength(0)
  })
})

describe('GitHub connector: owners and invitations', () => {
  it('an organisation owner already has access: nothing added, nothing removed', async () => {
    configure()
    h.members.set('octo-cat', 'admin')
    const ref = await githubConnector.grant(m, 'developers')
    expect(ref).toEqual({ login: 'octo-cat', team: 'developers', preexisting: true, orgAdmin: true, addedToOrg: false })
    await githubConnector.revoke(m, 'developers', ref)
    expect(h.calls.some(c => c.method === 'PUT' || (c.method === 'DELETE' && c.path !== '/app/installations/77/access_tokens'))).toBe(false)
  })

  it('check: a pending team invitation becomes active, or is gone', async () => {
    configure()
    const ref = await githubConnector.grant(m, 'developers')
    h.members.set('octo-cat', 'member')
    expect(await githubConnector.check!(m, 'developers', ref)).toMatchObject({ state: 'active', addedToOrg: true })
    h.teams.get('developers')!.delete('octo-cat')
    expect(await githubConnector.check!(m, 'developers', ref)).toBeNull()
    expect(await githubConnector.check!(m, 'developers', { login: 'octo-cat', state: 'active' })).toEqual({ login: 'octo-cat', state: 'active' })
  })
})
