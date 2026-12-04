import { generateKeyPairSync, createVerify } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const net = vi.hoisted(() => ({ sent: [] as { opts: any; body: string }[], answers: [] as { status: number; text: string }[], fail: null as Error | null }))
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
        req.end = () =>
          queueMicrotask(() => {
            if (net.fail) return req.emit('error', net.fail)
            const a = net.answers.shift() ?? { status: 200, text: '{}' }
            const res: any = new EventEmitter()
            res.statusCode = a.status
            res.destroy = () => {}
            cb(res)
            res.emit('data', Buffer.from(a.text))
            res.emit('close')
          })
        return req
      },
    },
  }
})
vi.mock('@controller/lib/outreach/db', () => ({}))

import { cellOf, sheetsAppend } from '@controller/lib/outreach/workflows/nodes/google-sheets'
import { RunLogger, withRunLog } from '@controller/lib/outreach/workflows/run-log'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const KEY_JSON = JSON.stringify({ client_email: 'bot@proj.iam.gserviceaccount.com', private_key: PEM })
const NOW = new Date('2026-12-05T03:30:00.000Z')
const SHEET = '1AbCdEfGhIjKlMnOpQrStUv'
const decode = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString())

const ctx = (config: Record<string, unknown>) => ({ config, now: NOW, signal: undefined }) as any
const run = (config: Record<string, unknown>): Promise<any> => sheetsAppend.execute(ctx({ credentials: KEY_JSON, spreadsheetId: SHEET, sheet: 'Leads', values: { name: 'Asha', phone: '9876543210' }, ...config }))

beforeEach(() => {
  net.sent.length = 0
  net.answers = [{ status: 200, text: '{"access_token":"ya29.fake-access-token","expires_in":3600}' }, { status: 200, text: '{"updates":{"updatedRows":1}}' }]
  net.fail = null
})
afterEach(() => vi.unstubAllEnvs())

describe('sheets.append', () => {
  it('signs an RS256 JWT, swaps it for a token, then appends one USER_ENTERED row', async () => {
    const r = await run({})
    expect(r).toEqual({ kind: 'next', port: 'ok', output: { ok: true, status: 200 } })
    expect(net.sent).toHaveLength(2)

    const [tok, app] = net.sent
    expect(tok.opts).toMatchObject({ method: 'POST', hostname: 'oauth2.googleapis.com', path: '/token' })
    expect(tok.opts.headers['content-type']).toBe('application/x-www-form-urlencoded')
    const form = new URLSearchParams(tok.body)
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer')
    const [h, c, s] = form.get('assertion')!.split('.')
    expect(decode(h)).toEqual({ alg: 'RS256', typ: 'JWT' })
    const iat = Math.floor(NOW.getTime() / 1000)
    expect(decode(c)).toEqual({ iss: 'bot@proj.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/spreadsheets', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true)

    expect(app.opts).toMatchObject({ method: 'POST', hostname: 'sheets.googleapis.com' })
    expect(app.opts.path).toBe(`/v4/spreadsheets/${SHEET}/values/Leads:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`)
    expect(app.opts.headers.authorization).toBe('Bearer ya29.fake-access-token')
    expect(JSON.parse(app.body)).toEqual({ values: [['Asha', '9876543210']] })
  })

  it('quotes a sheet name with spaces and defaults to Sheet1', async () => {
    await run({ sheet: "Q4 'Leads'" })
    expect(net.sent[1].opts.path).toContain(`/values/${encodeURIComponent("'Q4 ''Leads'''")}:append`)
    net.sent.length = 0
    net.answers = [{ status: 200, text: '{"access_token":"ya29.tok2"}' }, { status: 200, text: '{}' }]
    await run({ sheet: '' })
    expect(net.sent[1].opts.path).toContain('/values/Sheet1:append')
  })

  it('appends values in the listed order and keeps a leading = as text', async () => {
    await run({ values: { b: 'two', a: 1, c: '=HYPERLINK("x")', d: null, e: true, f: { x: 1 } } })
    expect(JSON.parse(net.sent[1].body).values).toEqual([['two', 1, `'=HYPERLINK("x")`, '', true, '{"x":1}']])
    expect(cellOf('plain')).toBe('plain')
  })

  it('reads the key from a secret and never lets it, the JWT or the token out', async () => {
    vi.stubEnv('WORKFLOW_SECRET_GOOGLE_SERVICE_ACCOUNT_JSON', KEY_JSON)
    net.answers = [{ status: 200, text: '{"access_token":"ya29.fake-access-token"}' }, { status: 403, text: 'denied for Bearer ya29.fake-access-token with key ' + PEM }]
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    const r = await withRunLog(log, () => run({ credentials: '{{secrets.GOOGLE_SERVICE_ACCOUNT_JSON}}' }))
    expect(r).toMatchObject({ port: 'error', output: { ok: false, status: 403 } })
    const seen = JSON.stringify([r, add.mock.calls])
    expect(seen).not.toContain('ya29.fake-access-token')
    expect(seen).not.toContain('PRIVATE KEY')
    expect(seen).not.toContain(net.sent[0].body.split('assertion=')[1])
    expect(add.mock.calls[0][0].data).toMatchObject({ host: 'sheets.googleapis.com', status: 403 })
  })

  it('fails a missing secret with missing_secret:NAME before any request', async () => {
    const r = await run({ credentials: '{{secrets.GOOGLE_SERVICE_ACCOUNT_JSON}}' })
    expect(r).toMatchObject({ port: 'error', output: { ok: false, error: 'missing_secret:GOOGLE_SERVICE_ACCOUNT_JSON' } })
    expect(net.sent).toHaveLength(0)
  })

  it.each([
    ['bad_credentials', { credentials: 'not json' }],
    ['bad_credentials', { credentials: '{"client_email":"a@b"}' }],
    ['host_not_allowed', { credentials: JSON.stringify({ client_email: 'a@b', private_key: PEM, token_uri: 'https://evil.example.com/token' }) }],
    ['bad_spreadsheet_id', { spreadsheetId: '../etc/passwd' }],
    ['spreadsheet_id_required', { spreadsheetId: '' }],
    ['values_required', { values: {} }],
    ['credentials_required', { credentials: '' }],
  ])('refuses %s without sending', async (code, config) => {
    expect(await run(config)).toMatchObject({ port: 'error', output: { ok: false, error: code } })
    expect(net.sent).toHaveLength(0)
  })

  it('accepts a token_uri on googleapis.com as the JWT audience', async () => {
    await run({ credentials: JSON.stringify({ client_email: 'a@b', private_key: PEM, token_uri: 'https://oauth2.googleapis.com/token' }) })
    expect(net.sent).toHaveLength(2)
  })

  it('takes the error exit when the token endpoint refuses, naming the status', async () => {
    net.answers = [{ status: 400, text: '{"error":"invalid_grant","error_description":"Invalid JWT Signature."}' }]
    const r = await run({})
    expect(r.port).toBe('error')
    expect(r.output).toMatchObject({ ok: false, status: 400 })
    expect(r.output.error).toContain('token_http_400')
    expect(r.output.error).toContain('invalid_grant')
    expect(net.sent).toHaveLength(1)
  })

  it('takes the error exit when the connection fails', async () => {
    net.fail = new Error('connect ETIMEDOUT')
    expect(await run({})).toMatchObject({ port: 'error', output: { ok: false, error: 'connect ETIMEDOUT' } })
  })
})
