import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))

import {
  applyAuth,
  cachedToken,
  clearTokenCache,
  ConnectionError,
  createConnection,
  deleteConnection,
  getConnectionView,
  listConnections,
  resolveUrl,
  scrubSecrets,
  toView,
  updateConnection,
  type Connection,
} from '@controller/lib/outreach/workflows/connections'

const SECRET = 'sk-live-1234567890abcdef'
const ID = '11111111-1111-4111-8111-111111111111'

const conn = (over: Partial<Connection> = {}): Connection => ({
  id: ID,
  name: 'Acme',
  kind: 'bearer',
  secretNames: ['ACME_TOKEN'],
  settings: {},
  createdBy: 'admin:a1',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
})
const row = (c: Connection) => ({ id: c.id, name: c.name, kind: c.kind, secret_names: c.secretNames, settings: c.settings, created_by: c.createdBy, created_at: c.createdAt, updated_at: c.updatedAt })
const req = (body: string | null = null) => ({ url: new URL('https://api.example.com/v1'), method: body === null ? 'GET' : 'POST', body })

beforeEach(() => {
  m.query.mockReset()
  clearTokenCache()
  process.env.WORKFLOW_SECRET_ACME_TOKEN = SECRET
  process.env.WORKFLOW_SECRET_ACME_USER = 'alice-user'
  process.env.WORKFLOW_SECRET_ACME_PASS = 'p4ss-w0rd-long'
})
afterEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith('WORKFLOW_SECRET_')) delete process.env[k]
})

describe('applyAuth: each kind', () => {
  it('header uses the configured name (default X-API-Key)', async () => {
    expect((await applyAuth(conn({ kind: 'header', settings: { headerName: 'X-Acme' } }), req())).headers).toEqual({ 'x-acme': SECRET })
    expect((await applyAuth(conn({ kind: 'header' }), req())).headers).toEqual({ 'x-api-key': SECRET })
  })

  it('bearer sets Authorization', async () => {
    expect((await applyAuth(conn(), req())).headers).toEqual({ authorization: `Bearer ${SECRET}` })
  })

  it('basic encodes username:password', async () => {
    const r = await applyAuth(conn({ kind: 'basic', secretNames: ['ACME_USER', 'ACME_PASS'] }), req())
    expect(r.headers.authorization).toBe(`Basic ${Buffer.from('alice-user:p4ss-w0rd-long').toString('base64')}`)
    expect(r.secrets).toContain('alice-user')
  })

  it('query returns a parameter instead of a header', async () => {
    const r = await applyAuth(conn({ kind: 'query', settings: { queryName: 'key' } }), req())
    expect(r.query).toEqual([['key', SECRET]])
    expect(r.headers).toEqual({})
  })

  it('hmac signs the exact body with the algorithm, encoding and prefix', async () => {
    const body = '{"a":1}'
    const r = await applyAuth(conn({ kind: 'hmac', settings: { hmacAlgorithm: 'sha256', hmacHeader: 'X-Sig', hmacEncoding: 'hex', hmacPrefix: 'sha256=' } }), req(body))
    expect(r.headers['x-sig']).toBe(`sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`)
    const b = await applyAuth(conn({ kind: 'hmac', settings: { hmacAlgorithm: 'sha512', hmacEncoding: 'base64', hmacPrefix: '' } }), req(body))
    expect(b.headers['x-signature']).toBe(createHmac('sha512', SECRET).update(body).digest('base64'))
  })

  it('refuses with the missing secret name when a value is not set', async () => {
    delete process.env.WORKFLOW_SECRET_ACME_TOKEN
    const e = await applyAuth(conn(), req()).then(() => null, (x: unknown) => x)
    expect(e).toBeInstanceOf(ConnectionError)
    expect((e as ConnectionError).code).toBe('missing_secret:ACME_TOKEN')
    expect((e as ConnectionError).message).not.toContain(SECRET)
  })

  it('oauth2 posts the client credentials to the token URL and sends the token as a bearer', async () => {
    process.env.WORKFLOW_SECRET_CID = 'client-id-1'
    process.env.WORKFLOW_SECRET_CSEC = 'client-secret-1'
    const post = vi.fn(async () => ({ status: 200, body: JSON.stringify({ access_token: 'tok-abcdef', expires_in: 3600 }) }))
    const c = conn({ kind: 'oauth2_client_credentials', secretNames: ['CID', 'CSEC'], settings: { tokenUrl: 'https://auth.example.com/token', scope: 'read' } })
    const r = await applyAuth(c, req(), { post })
    expect(r.headers.authorization).toBe('Bearer tok-abcdef')
    expect(r.secrets).toContain('tok-abcdef')
    const [url, form] = post.mock.calls[0] as unknown as [string, string]
    expect(url).toBe('https://auth.example.com/token')
    const p = new URLSearchParams(form)
    expect(Object.fromEntries(p)).toEqual({ grant_type: 'client_credentials', client_id: 'client-id-1', client_secret: 'client-secret-1', scope: 'read' })
  })

  it('oauth2 does not echo the token answer when the request fails', async () => {
    process.env.WORKFLOW_SECRET_CID = 'client-id-1'
    process.env.WORKFLOW_SECRET_CSEC = 'client-secret-1'
    const post = async () => ({ status: 401, body: '{"error":"bad client client-secret-1"}' })
    const c = conn({ kind: 'oauth2_client_credentials', secretNames: ['CID', 'CSEC'], settings: { tokenUrl: 'https://auth.example.com/token' } })
    const e = (await applyAuth(c, req(), { post }).then(() => null, (x: unknown) => x)) as ConnectionError
    expect(e.code).toBe('oauth_failed')
    expect(e.message).toBe('The token request failed (HTTP 401)')
  })
})

describe('OAuth2 token cache', () => {
  it('serves the cached token until a minute before expiry, then refreshes', async () => {
    let t = 1_000_000
    const fresh = vi.fn(async () => ({ token: `t${fresh.mock.calls.length}`, ttlS: 600 }))
    expect(await cachedToken('k', fresh, () => t)).toBe('t1')
    t += 400_000
    expect(await cachedToken('k', fresh, () => t)).toBe('t1')
    t += 150_000 // 550 s in: inside the 60 s margin of the 600 s lifetime
    expect(await cachedToken('k', fresh, () => t)).toBe('t2')
    expect(fresh).toHaveBeenCalledTimes(2)
  })

  it('fetches once for concurrent callers (single flight)', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => (release = r))
    const fresh = vi.fn(async () => {
      await gate
      return { token: 'one', ttlS: 600 }
    })
    const all = Promise.all([cachedToken('k2', fresh), cachedToken('k2', fresh), cachedToken('k2', fresh)])
    release()
    expect(await all).toEqual(['one', 'one', 'one'])
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  it('does not cache a failed fetch', async () => {
    const fresh = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ token: 'ok', ttlS: 60 })
    await expect(cachedToken('k3', fresh)).rejects.toThrow('boom')
    expect(await cachedToken('k3', fresh)).toBe('ok')
  })

  it('keys by the connection edit, so a changed connection fetches a new token', async () => {
    process.env.WORKFLOW_SECRET_CID = 'client-id-1'
    process.env.WORKFLOW_SECRET_CSEC = 'client-secret-1'
    const post = vi.fn(async () => ({ status: 200, body: JSON.stringify({ access_token: `tok-${post.mock.calls.length}`, expires_in: 3600 }) }))
    const base = conn({ kind: 'oauth2_client_credentials', secretNames: ['CID', 'CSEC'], settings: { tokenUrl: 'https://auth.example.com/token' } })
    await applyAuth(base, req(), { post })
    await applyAuth(base, req(), { post })
    expect(post).toHaveBeenCalledTimes(1)
    await applyAuth({ ...base, updatedAt: '2026-12-02T00:00:00.000Z' }, req(), { post })
    expect(post).toHaveBeenCalledTimes(2)
  })
})

describe('resolveUrl', () => {
  const c = conn({ settings: { baseUrl: 'https://api.example.com/v1' } })
  it('joins a path to the base URL and keeps a same-origin URL', () => {
    expect(resolveUrl(c, '/users')).toBe('https://api.example.com/v1/users')
    expect(resolveUrl(c, 'https://api.example.com/other')).toBe('https://api.example.com/other')
  })
  it('refuses another host so the credentials cannot be sent elsewhere', () => {
    expect(() => resolveUrl(c, 'https://evil.example.net/x')).toThrow(ConnectionError)
  })
  it('passes anything through when there is no base URL', () => {
    expect(resolveUrl(conn(), 'https://any.example.org/x')).toBe('https://any.example.org/x')
  })
})

describe('scrubSecrets', () => {
  it('blanks a secret inside nested strings', () => {
    expect(scrubSecrets({ a: [`x ${SECRET} y`], b: { c: SECRET } }, [SECRET])).toEqual({ a: ['x [redacted] y'], b: { c: '[redacted]' } })
  })
})

describe('no API view holds a secret value', () => {
  it('toView, list, get, create and update carry names and set/missing only', async () => {
    const c = conn()
    expect(JSON.stringify(toView(c))).not.toContain(SECRET)
    expect(toView(c).secrets).toEqual([{ name: 'ACME_TOKEN', slot: 'token', set: true }])
    delete process.env.WORKFLOW_SECRET_ACME_TOKEN
    expect(toView(c).secrets[0].set).toBe(false)
    process.env.WORKFLOW_SECRET_ACME_TOKEN = SECRET

    m.query.mockResolvedValueOnce({ rows: [row(c)] })
    expect(JSON.stringify(await listConnections())).not.toContain(SECRET)

    m.query.mockResolvedValueOnce({ rows: [row(c)] }).mockResolvedValueOnce({ rows: [{ id: 'w1', name: 'Flow', status: 'active', draft: true, published: false }] })
    expect(JSON.stringify(await getConnectionView(ID))).not.toContain(SECRET)

    m.query.mockResolvedValueOnce({ rows: [row(c)] })
    const created = await createConnection({ name: 'Acme', kind: 'bearer', secretNames: ['ACME_TOKEN'] }, { label: 'admin:a1' })
    expect(JSON.stringify(created)).not.toContain(SECRET)
    expect(m.query.mock.calls[3][1]).toEqual(['Acme', 'bearer', ['ACME_TOKEN'], '{}', 'admin:a1'])

    m.query.mockResolvedValueOnce({ rows: [row(c)] }).mockResolvedValueOnce({ rows: [row(c)] })
    expect(JSON.stringify(await updateConnection(ID, { name: 'Acme 2' }))).not.toContain(SECRET)
  })
})

describe('create and update validation', () => {
  it('checks the kind, name, secret slots and settings', async () => {
    const make = (b: Record<string, unknown>) => createConnection(b, { label: 'x' })
    await expect(make({ name: 'a', kind: 'nope', secretNames: [] })).rejects.toMatchObject({ code: 'bad_kind', status: 400 })
    await expect(make({ name: '', kind: 'bearer', secretNames: ['A'] })).rejects.toMatchObject({ code: 'bad_name' })
    await expect(make({ name: 'a', kind: 'basic', secretNames: ['A'] })).rejects.toMatchObject({ code: 'bad_secrets' })
    await expect(make({ name: 'a', kind: 'bearer', secretNames: ['lower'] })).rejects.toMatchObject({ code: 'bad_secrets' })
    await expect(make({ name: 'a', kind: 'oauth2_client_credentials', secretNames: ['A', 'B'], settings: {} })).rejects.toMatchObject({ code: 'bad_settings' })
    await expect(make({ name: 'a', kind: 'bearer', secretNames: ['A'], settings: { baseUrl: 'http://plain.example.com' } })).rejects.toMatchObject({ code: 'bad_settings' })
    await expect(make({ name: 'a', kind: 'header', secretNames: ['A'], settings: { headerName: 'Host' } })).rejects.toMatchObject({ code: 'bad_settings' })
    expect(m.query).not.toHaveBeenCalled()
  })

  it('maps a duplicate name to 409', async () => {
    m.query.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }))
    await expect(createConnection({ name: 'Acme', kind: 'bearer', secretNames: ['A'] }, { label: 'x' })).rejects.toMatchObject({ code: 'name_taken', status: 409 })
  })

  it('update of a missing connection is 404', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    await expect(updateConnection(ID, { name: 'x' })).rejects.toMatchObject({ status: 404 })
  })
})

describe('deleteConnection', () => {
  const use = (status: string, published: boolean) => ({ id: 'w1', name: 'Flow', status, draft: true, published })

  it('is refused while a published, active workflow uses it', async () => {
    m.query.mockResolvedValueOnce({ rows: [row(conn())] }).mockResolvedValueOnce({ rows: [use('active', true)] })
    await expect(deleteConnection(ID)).rejects.toMatchObject({ code: 'in_use', status: 409 })
    expect(m.query).toHaveBeenCalledTimes(2)
  })

  it('goes ahead for a draft-only or paused use, and when nothing uses it', async () => {
    m.query.mockResolvedValueOnce({ rows: [row(conn())] }).mockResolvedValueOnce({ rows: [use('draft', false), use('paused', true)] }).mockResolvedValueOnce({ rows: [] })
    await deleteConnection(ID)
    expect(m.query.mock.calls[2][0]).toContain('DELETE FROM workflow_connections')
  })

  it('is 404 for an unknown id', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    await expect(deleteConnection(ID)).rejects.toMatchObject({ status: 404 })
  })
})
