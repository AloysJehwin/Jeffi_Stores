import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { tailscaleConnector, tailscaleTags } from '@controller/lib/team-access/connectors/tailscale'

const m = { id: 'member-1', email: 'Dev@Jeffi.test', name: 'Dev' }
const calls: { method: string; path: string; body: string; auth: string }[] = []
let users: any[]
let invites: any[]
let inviteGone: boolean

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  calls.length = 0
  users = []
  invites = []
  inviteGone = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      const method = init?.method || 'GET'
      const p = url.replace('https://api.tailscale.com/api/v2', '')
      calls.push({ method, path: p, body: String(init?.body ?? ''), auth: init?.headers?.Authorization })
      if (method === 'GET' && p.endsWith('/users')) return json(200, { users })
      if (method === 'GET' && p.endsWith('/user-invites')) return json(200, invites)
      if (method === 'POST' && p.endsWith('/user-invites')) return json(200, [{ id: 'inv-1' }])
      if (p.startsWith('/user-invites/')) return inviteGone ? json(404, { message: 'not found' }) : json(200, {})
      if (method === 'POST' && p.endsWith('/delete')) return json(200, {})
      return json(500, { message: 'boom' })
    })
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const configure = () => {
  vi.stubEnv('TEAM_TAILSCALE_API_KEY', 'tskey-api-xyz')
  vi.stubEnv('TEAM_TAILSCALE_TAILNET', '-')
  vi.stubEnv('TEAM_ACCESS_LIVE', '1')
}

describe('Tailscale connector status', () => {
  it('names missing settings, then reports configured with the key note', () => {
    expect(tailscaleConnector.status()).toMatchObject({ configured: false, missing: ['TEAM_TAILSCALE_API_KEY', 'TEAM_TAILSCALE_TAILNET'] })
    configure()
    const s = tailscaleConnector.status()
    expect(s).toMatchObject({ configured: true, missing: [], targets: [{ id: 'tag:dev', label: 'tag:dev' }] })
    expect(s.notes).toEqual(['Uses a user-owned API key (full admin on the tailnet): Tailscale allows invites only with one.'])
    expect(JSON.stringify(s)).not.toContain('tskey-api-xyz')
  })

  it('treats an expired key as not configured and warns before expiry', () => {
    configure()
    vi.stubEnv('TEAM_TAILSCALE_API_KEY_EXPIRES', '2020-01-01')
    expect(tailscaleConnector.status()).toMatchObject({ configured: false, missing: ['TEAM_TAILSCALE_API_KEY (expired 2020-01-01)'] })
    vi.stubEnv('TEAM_TAILSCALE_API_KEY_EXPIRES', '2999-01-01')
    const s = tailscaleConnector.status()
    expect(s.configured).toBe(true)
    expect(s.notes).toContain('The API key expires on 2999-01-01; replace it before then.')
  })

  it('keeps only safe tags', () => {
    vi.stubEnv('TEAM_TAILSCALE_TAGS', 'tag:dev,tag:prod-db,tag:Bad,tag:ci-runner,tag:admin,tag:staging,dev,tag:web-server,tag:qa-1')
    expect(tailscaleTags()).toEqual(['tag:dev', 'tag:staging', 'tag:qa-1'])
  })
})

describe('Tailscale connector grant', () => {
  it('refuses when not configured, live off, or for other tags', async () => {
    await expect(tailscaleConnector.grant(m, 'tag:dev')).rejects.toThrow(/not configured/)
    configure()
    vi.stubEnv('TEAM_ACCESS_LIVE', '')
    await expect(tailscaleConnector.grant(m, 'tag:dev')).rejects.toThrow(/outside production/)
    vi.stubEnv('TEAM_ACCESS_LIVE', '1')
    await expect(tailscaleConnector.grant(m, 'tag:prod')).rejects.toThrow(/not an allowlisted Tailscale target/)
    expect(calls).toHaveLength(0)
  })

  it('creates a member invite', async () => {
    configure()
    expect(await tailscaleConnector.grant(m, 'tag:dev')).toEqual({ inviteId: 'inv-1', email: 'Dev@Jeffi.test' })
    const post = calls.find(c => c.method === 'POST')!
    expect(post.path).toBe('/tailnet/-/user-invites')
    expect(JSON.parse(post.body)).toEqual([{ role: 'member', email: 'Dev@Jeffi.test' }])
    expect(post.auth).toBe('Bearer tskey-api-xyz')
  })

  it('reuses an open invite', async () => {
    configure()
    invites = [{ id: 'inv-9', email: 'dev@jeffi.test', role: 'member' }]
    expect(await tailscaleConnector.grant(m, 'tag:dev')).toEqual({ inviteId: 'inv-9', email: 'Dev@Jeffi.test' })
    expect(calls.some(c => c.method === 'POST')).toBe(false)
  })

  it('returns existing for a member user and refuses an admin', async () => {
    configure()
    users = [{ id: 'u1', loginName: 'dev@jeffi.test', role: 'member', status: 'active' }]
    expect(await tailscaleConnector.grant(m, 'tag:dev')).toEqual({ userId: 'u1', existing: true })
    users = [{ id: 'u1', loginName: 'dev@jeffi.test', role: 'admin', status: 'active' }]
    await expect(tailscaleConnector.grant(m, 'tag:dev')).rejects.toThrow('Dev@Jeffi.test has the admin role on the tailnet; not touching them.')
    expect(calls.some(c => c.method === 'POST')).toBe(false)
  })

  it('reports API errors with method, path and status', async () => {
    configure()
    vi.stubGlobal('fetch', vi.fn(async () => json(401, { message: 'bad key' })))
    await expect(tailscaleConnector.grant(m, 'tag:dev')).rejects.toThrow('Tailscale GET /tailnet/-/users failed (401): bad key')
  })
})

describe('Tailscale connector revoke', () => {
  it('cancels a pending invite', async () => {
    configure()
    await tailscaleConnector.revoke(m, 'tag:dev', { inviteId: 'inv-1', email: m.email })
    expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['GET /user-invites/inv-1', 'DELETE /user-invites/inv-1'])
  })

  it('deletes an accepted member', async () => {
    configure()
    inviteGone = true
    users = [{ id: 'u1', loginName: 'dev@jeffi.test', role: 'member', status: 'active' }]
    await tailscaleConnector.revoke(m, 'tag:dev', { inviteId: 'inv-1', email: m.email })
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/users/u1/delete' })
  })

  it('refuses an admin, and does nothing when the user is gone or the grant was existing', async () => {
    configure()
    inviteGone = true
    users = [{ id: 'u1', loginName: 'dev@jeffi.test', role: 'owner', status: 'active' }]
    await expect(tailscaleConnector.revoke(m, 'tag:dev', { inviteId: 'inv-1', email: m.email })).rejects.toThrow(/not touching them/)
    expect(calls.some(c => c.path.endsWith('/delete'))).toBe(false)
    users = []
    await expect(tailscaleConnector.revoke(m, 'tag:dev', { inviteId: 'inv-1', email: m.email })).resolves.toBeUndefined()
    calls.length = 0
    await tailscaleConnector.revoke(m, 'tag:dev', { existing: true, userId: 'u1' })
    expect(calls).toHaveLength(0)
  })
})
