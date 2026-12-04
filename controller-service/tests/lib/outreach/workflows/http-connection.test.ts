import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// http.request with a connection: the auth is applied when the request is sent, and no secret reaches the output, the error or the log.

const net = vi.hoisted(() => ({ sent: [] as any[], tokenStatus: 200 }))
vi.mock('node:https', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    default: {
      request: (opts: any, cb: (r: any) => void) => {
        const req: any = new EventEmitter()
        const call = { opts, body: '' }
        net.sent.push(call)
        req.write = (b: string) => { call.body += b }
        req.destroy = () => {}
        req.end = () => {
          const res: any = new EventEmitter()
          const isToken = opts.path === '/oauth/token'
          res.statusCode = isToken ? net.tokenStatus : 200
          res.destroy = () => {}
          cb(res)
          // The API answer echoes the credentials it was sent, as a careless server might.
          const body = isToken ? JSON.stringify({ access_token: 'tok-from-server-9999', expires_in: 3600 }) : JSON.stringify({ seen: opts.headers.authorization ?? opts.path, signature: opts.headers['x-sig'] ?? null })
          res.emit('data', Buffer.from(body))
          res.emit('close')
        }
        return req
      },
    },
  }
})

const db = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: db.query }) }))
vi.mock('@controller/lib/outreach/agent/invoke', () => ({}))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({}))
vi.mock('@controller/lib/outreach/agent/limits', () => ({}))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({}))
vi.mock('@controller/lib/outreach/prompt', () => ({}))

import { httpRequest, testConnection } from '@controller/lib/outreach/workflows/nodes/http'
import { clearTokenCache, type Connection } from '@controller/lib/outreach/workflows/connections'
import { RunLogger, withRunLog } from '@controller/lib/outreach/workflows/run-log'

const ID = '22222222-2222-4222-8222-222222222222'
const CLIENT_ID = 'client-id-abc123'
const CLIENT_SECRET = 'client-secret-xyz789'
const TOKEN = 'tok-from-server-9999'

const oauth: Connection = {
  id: ID,
  name: 'Partner API',
  kind: 'oauth2_client_credentials',
  secretNames: ['PARTNER_ID', 'PARTNER_SECRET'],
  settings: { baseUrl: 'https://93.184.216.34', tokenUrl: 'https://93.184.216.34/oauth/token', scope: 'orders.read' },
  createdBy: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}
const rowOf = (c: Connection) => ({ id: c.id, name: c.name, kind: c.kind, secret_names: c.secretNames, settings: c.settings, created_by: c.createdBy, created_at: c.createdAt, updated_at: c.updatedAt })

const ctx = (config: Record<string, unknown>) =>
  ({
    config: { url: '/orders', connectionId: ID, method: 'GET', ...config },
    workflow: { id: 'w1', slug: 'cod', audience: 'shopper' },
    node: { id: 'n1', type: 'http.request', config: {}, position: { x: 0, y: 0 } },
    run: { id: 'r1', context: { trigger: { kind: 'trigger.event', data: {} }, vars: {}, nodes: {} } },
    contact: { id: 'c1', phone: '+919876543210', extra: {} },
  }) as any

beforeEach(() => {
  net.sent.length = 0
  net.tokenStatus = 200
  clearTokenCache()
  db.query.mockReset()
  db.query.mockResolvedValue({ rows: [rowOf(oauth)] })
  process.env.WORKFLOW_SECRET_PARTNER_ID = CLIENT_ID
  process.env.WORKFLOW_SECRET_PARTNER_SECRET = CLIENT_SECRET
})
afterEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith('WORKFLOW_SECRET_')) delete process.env[k]
})

describe('http.request with an OAuth2 client-credentials connection', () => {
  it('fetches a token, calls the API with it, and keeps every secret out of the output and the log', async () => {
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    const r: any = await withRunLog(log, () => httpRequest.execute(ctx({})))
    expect(r.port).toBe('ok')

    const [tokenCall, apiCall] = net.sent
    expect(tokenCall.opts).toMatchObject({ method: 'POST', path: '/oauth/token' })
    expect(tokenCall.opts.headers['content-type']).toBe('application/x-www-form-urlencoded')
    expect(Object.fromEntries(new URLSearchParams(tokenCall.body))).toEqual({ grant_type: 'client_credentials', client_id: CLIENT_ID, client_secret: CLIENT_SECRET, scope: 'orders.read' })
    expect(apiCall.opts).toMatchObject({ method: 'GET', path: '/orders' })
    expect(apiCall.opts.headers.authorization).toBe(`Bearer ${TOKEN}`)

    // The server echoed the bearer; the output holds the redaction instead.
    const dump = JSON.stringify({ r, logged: add.mock.calls, secrets: undefined })
    for (const s of [TOKEN, CLIENT_SECRET]) expect(dump).not.toContain(s)
    expect(r.output.body.seen).toContain('[redacted]')
    expect(log.secretValues).toContain(TOKEN)
  })

  it('reuses the cached token on the next call', async () => {
    await httpRequest.execute(ctx({}))
    await httpRequest.execute(ctx({ url: '/orders/2' }))
    expect(net.sent.filter(c => c.opts.path === '/oauth/token')).toHaveLength(1)
    expect(net.sent.filter(c => c.opts.path.startsWith('/orders'))).toHaveLength(2)
  })

  it('takes the error exit, without the answer body, when the token request fails', async () => {
    net.tokenStatus = 401
    const r: any = await httpRequest.execute(ctx({}))
    expect(r).toMatchObject({ port: 'error', output: { ok: false, error: 'oauth_failed', message: 'The token request failed (HTTP 401)' } })
    expect(JSON.stringify(r)).not.toContain(CLIENT_SECRET)
    expect(net.sent).toHaveLength(1)
  })

  it('refuses a URL on another host than the connection base URL, before any call', async () => {
    const r: any = await httpRequest.execute(ctx({ url: 'https://8.8.8.8/steal' }))
    expect(r).toMatchObject({ port: 'error', output: { error: 'connection_host' } })
    expect(net.sent).toHaveLength(0)
  })

  it('errors when the connection is gone or a secret is missing', async () => {
    db.query.mockResolvedValueOnce({ rows: [] })
    expect(((await httpRequest.execute(ctx({}))) as any).output.error).toBe('connection_missing')
    delete process.env.WORKFLOW_SECRET_PARTNER_SECRET
    expect(((await httpRequest.execute(ctx({}))) as any).output.error).toBe('missing_secret:PARTNER_SECRET')
  })
})

describe('http.request with the other kinds', () => {
  const use = (c: Partial<Connection>) => db.query.mockResolvedValue({ rows: [rowOf({ ...oauth, ...c, settings: { baseUrl: 'https://93.184.216.34', ...(c.settings ?? {}) } })] })

  it('a query key is added to the URL and never logged', async () => {
    process.env.WORKFLOW_SECRET_KEYQ = 'query-key-value-1'
    use({ kind: 'query', secretNames: ['KEYQ'], settings: { queryName: 'key' } })
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    const r: any = await withRunLog(log, () => httpRequest.execute(ctx({})))
    expect(net.sent[0].opts.path).toBe('/orders?key=query-key-value-1')
    expect(r.port).toBe('ok')
    expect(JSON.stringify([r, add.mock.calls])).not.toContain('query-key-value-1')
  })

  it('an HMAC connection signs the JSON body it sends', async () => {
    process.env.WORKFLOW_SECRET_SIGN = 'signing-secret-1'
    use({ kind: 'hmac', secretNames: ['SIGN'], settings: { hmacHeader: 'X-Sig' } })
    await httpRequest.execute(ctx({ method: 'POST' }))
    const { createHmac } = await import('node:crypto')
    expect(net.sent[0].opts.headers['x-sig']).toBe(`sha256=${createHmac('sha256', 'signing-secret-1').update(net.sent[0].body).digest('hex')}`)
  })
})

describe('testConnection', () => {
  it('returns status, timing and a redacted excerpt', async () => {
    const r = await testConnection(oauth, 'https://93.184.216.34/me')
    expect(r).toMatchObject({ ok: true, status: 200 })
    expect(typeof r.ms).toBe('number')
    expect(r.bodyExcerpt).toContain('[redacted]')
    expect(JSON.stringify(r)).not.toContain(TOKEN)
  })

  it('uses the base URL when no URL is given and refuses a private host', async () => {
    expect((await testConnection(oauth)).ok).toBe(true)
    const bad = await testConnection({ ...oauth, settings: { ...oauth.settings, baseUrl: undefined } }, 'https://127.0.0.1/x')
    expect(bad).toMatchObject({ ok: false, status: 0 })
    expect(bad.error).toContain('private_address')
  })

  it('reports a failed token request without echoing it', async () => {
    net.tokenStatus = 500
    const r = await testConnection(oauth, 'https://93.184.216.34/me')
    expect(r).toMatchObject({ ok: false, status: 0 })
    expect(r.error).toContain('oauth_failed')
    expect(JSON.stringify(r)).not.toContain(CLIENT_SECRET)
  })
})
