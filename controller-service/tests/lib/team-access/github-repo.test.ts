import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import crypto from 'crypto'
import { githubConnector, githubReader, githubRootRepo } from '@controller/lib/team-access/connectors/github'

const pem = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
const T = 'repo:AloysJehwin/Jeffi_Stores'
const h = { calls: [] as { method: string; path: string; body: any }[], collaborators: new Set<string>(['UtkarshDhavale']), invites: new Map<number, string>(), seq: 100 }
const m = { id: 'u1', email: 'dev@jeffi.test', name: 'Dev', githubLogin: 'octo-cat' }

function fetchMock(url: string, init: any) {
  const path = url.replace('https://api.github.com', '')
  const method = init.method as string
  h.calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined })
  const json = (status: number, data: any = {}) => ({ ok: status < 400, status, json: async () => data })
  let r: RegExpMatchArray | null
  if (method === 'GET' && path === '/repos/AloysJehwin/Jeffi_Stores/installation') return json(200, { id: 9 })
  if (method === 'GET' && path === '/orgs/jeffi/installation') return json(200, { id: 77 })
  if (method === 'POST' && /^\/app\/installations\/(9|77)\/access_tokens$/.test(path)) return json(201, { token: 'ghs_x' })
  if ((r = path.match(/^\/repos\/AloysJehwin\/Jeffi_Stores\/collaborators\/([^/]+)$/))) {
    if (method === 'GET') return h.collaborators.has(r[1]) ? json(204) : json(404, { message: 'Not Found' })
    if (method === 'PUT') {
      const id = ++h.seq
      h.invites.set(id, r[1])
      return json(201, { id })
    }
    if (method === 'DELETE') return (h.collaborators.delete(r[1]), json(204))
  }
  if ((r = path.match(/^\/repos\/AloysJehwin\/Jeffi_Stores\/invitations\/(\d+)$/)) && method === 'DELETE') return (h.invites.delete(Number(r[1])), json(204))
  return json(500, { message: 'unrouted' })
}

const configure = () => {
  vi.stubEnv('TEAM_GITHUB_APP_ID', '12345')
  vi.stubEnv('TEAM_GITHUB_PRIVATE_KEY', pem.replace(/\n/g, '\\n'))
  vi.stubEnv('TEAM_GITHUB_ORG', 'jeffi')
  vi.stubEnv('TEAM_GITHUB_REPO_APP_ID', '555')
  vi.stubEnv('TEAM_GITHUB_REPO_PRIVATE_KEY', pem.replace(/\n/g, '\\n'))
  vi.stubEnv('TEAM_GITHUB_ROOT_REPO', 'AloysJehwin/Jeffi_Stores')
  vi.stubEnv('TEAM_ACCESS_LIVE', '1')
}

beforeEach(() => {
  h.calls.length = 0
  h.collaborators = new Set(['UtkarshDhavale'])
  h.invites.clear()
  h.seq = 100
  vi.stubGlobal('fetch', vi.fn(async (u: string, i: any) => fetchMock(u, i)))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('GitHub connector: the root repo', () => {
  it('lists the repo target only once its app is set', () => {
    vi.stubEnv('TEAM_GITHUB_ROOT_REPO', 'not a repo')
    expect(githubRootRepo()).toBeNull()
    expect(githubConnector.status().targets.map(t => t.id)).not.toContain(T)
    expect(githubConnector.status().notes!.join(' ')).toMatch(/Root repo collaborators are off/)
    configure()
    expect(githubConnector.status().targets.map(t => t.id)).toContain(T)
  })

  it('invites the member as a collaborator with a repo-only token', async () => {
    configure()
    const ref = await githubConnector.grant(m, T)
    expect(ref).toEqual({ login: 'octo-cat', repo: 'AloysJehwin/Jeffi_Stores', preexisting: false, invitationId: 101 })
    const tok = h.calls.find(c => c.path === '/app/installations/9/access_tokens')!
    expect(tok.body).toEqual({ repositories: ['Jeffi_Stores'], permissions: { administration: 'write', metadata: 'read' } })
    expect(h.calls.some(c => c.method === 'PUT' && c.path === '/repos/AloysJehwin/Jeffi_Stores/collaborators/octo-cat')).toBe(true)
  })

  it('leaves existing collaborators and the owner alone; the owner counts as having access', async () => {
    configure()
    const ref = await githubConnector.grant({ ...m, githubLogin: 'UtkarshDhavale' }, T)
    expect(ref).toMatchObject({ preexisting: true })
    await githubConnector.revoke({ ...m, githubLogin: 'UtkarshDhavale' }, T, ref)
    expect(h.collaborators.has('UtkarshDhavale')).toBe(true)
    h.calls.length = 0
    const owner = await githubConnector.grant({ ...m, githubLogin: 'aloysjehwin' }, T)
    expect(owner).toEqual({ login: 'aloysjehwin', repo: 'AloysJehwin/Jeffi_Stores', preexisting: true, owner: true })
    expect(h.calls).toHaveLength(0)
    await githubConnector.revoke({ ...m, githubLogin: 'AloysJehwin' }, T, owner)
    await githubConnector.revoke({ ...m, githubLogin: 'AloysJehwin' }, T, { login: 'AloysJehwin' })
    expect(h.calls.some(c => c.method === 'DELETE')).toBe(false)
  })

  it('re-reads a pending invitation: still open, accepted or gone', async () => {
    configure()
    const ref = await githubConnector.grant(m, T)
    const list = vi.fn((): any[] => [{ id: ref.invitationId, expired: false, invitee: { login: 'octo-cat' } }])
    vi.stubGlobal('fetch', vi.fn(async (u: string, i: any) => (u.endsWith('/invitations?per_page=100') ? { ok: true, status: 200, json: async () => list() } : fetchMock(u, i))))
    expect(await githubConnector.check!(m, T, ref)).toEqual(ref)
    list.mockReturnValue([{ id: ref.invitationId, expired: true, invitee: { login: 'octo-cat' } }])
    expect(await githubConnector.check!(m, T, ref)).toBeNull()
    h.collaborators.add('octo-cat')
    expect(await githubConnector.check!(m, T, ref)).toMatchObject({ invitationId: null, state: 'active' })
  })

  it('revokes the pending invitation and the collaborator it added', async () => {
    configure()
    const ref = await githubConnector.grant(m, T)
    h.calls.length = 0
    await githubConnector.revoke(m, T, ref)
    expect(h.calls.filter(c => c.method === 'DELETE').map(c => c.path)).toEqual(['/repos/AloysJehwin/Jeffi_Stores/invitations/101', '/repos/AloysJehwin/Jeffi_Stores/collaborators/octo-cat'])
  })

  it('refuses another repo, a missing username and calls outside production', async () => {
    configure()
    await expect(githubConnector.grant(m, 'repo:someone/else')).rejects.toThrow(/not the configured root repo/)
    await expect(githubConnector.grant({ ...m, githubLogin: null }, T)).rejects.toThrow(/GitHub username/)
    await expect(githubConnector.revoke(m, 'repo:someone/else', { login: 'octo-cat' })).rejects.toThrow(/no longer the configured root repo/)
    vi.stubEnv('TEAM_ACCESS_LIVE', '')
    await expect(githubConnector.grant(m, T)).rejects.toThrow(/outside production/)
  })

  it('reads with metadata-only repo tokens for the activity feed', async () => {
    configure()
    const r = await githubReader()
    expect(r).toMatchObject({ org: 'jeffi', root: 'AloysJehwin/Jeffi_Stores' })
    expect(h.calls.find(c => c.path === '/app/installations/9/access_tokens')!.body).toEqual({ repositories: ['Jeffi_Stores'], permissions: { metadata: 'read' } })
  })
})
