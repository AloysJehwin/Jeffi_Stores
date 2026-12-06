import { describe, it, expect, vi } from 'vitest'

const net = vi.hoisted(() => ({ sent: [] as any[] }))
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
          res.statusCode = 200
          res.destroy = () => {}
          cb(res)
          res.emit('data', Buffer.from('{"ok":true}'))
          res.emit('close')
        }
        return req
      },
    },
  }
})
const resolveSecrets = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/outreach/workflows/secrets', () => ({ resolveSecrets }))

vi.mock('@controller/lib/outreach/agent/invoke', () => ({}))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({}))
vi.mock('@controller/lib/outreach/agent/limits', () => ({}))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({}))
vi.mock('@controller/lib/outreach/db', () => ({}))
vi.mock('@controller/lib/outreach/prompt', () => ({}))

import { HttpRefused, httpRequest, isPrivateAddress, requestBody, vetUrl } from '@controller/lib/outreach/workflows/nodes/http'
import { RunLogger, withRunLog } from '@controller/lib/outreach/workflows/run-log'

const public1 = async () => [{ address: '93.184.216.34', family: 4 }]
const refuses = async (url: string, lookup = public1) => {
  const e = await vetUrl(url, lookup).then(() => null, (x: unknown) => x)
  expect(e).toBeInstanceOf(HttpRefused)
  return (e as HttpRefused).code
}

describe('isPrivateAddress', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', 'not-an-ip'])('%s is not public', ip =>
    expect(isPrivateAddress(ip)).toBe(true)
  )
  it.each(['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])('%s is public', ip => expect(isPrivateAddress(ip)).toBe(false))
})

describe('vetUrl', () => {
  it('accepts an https URL whose host resolves to a public address, and pins that address', async () => {
    const r = await vetUrl('https://hooks.example.com/a?b=1', public1)
    expect(r).toMatchObject({ address: '93.184.216.34', family: 4 })
    expect(r.url.hostname).toBe('hooks.example.com')
  })

  it('refuses anything but https', async () => {
    expect(await refuses('http://example.com')).toBe('not_https')
    expect(await refuses('ftp://example.com')).toBe('not_https')
    expect(await refuses('not a url')).toBe('bad_url')
  })

  it('refuses credentials in the URL and local-looking names', async () => {
    expect(await refuses('https://user:pw@example.com')).toBe('credentials_in_url')
    expect(await refuses('https://localhost/x')).toBe('private_address')
    expect(await refuses('https://db.internal/x')).toBe('private_address')
  })

  it('refuses literal private, loopback and metadata addresses without a lookup', async () => {
    const lookup = vi.fn(public1)
    for (const host of ['127.0.0.1', '10.0.0.5', '169.254.169.254', '192.168.0.1', '[::1]', '[fd00::1]']) expect(await refuses(`https://${host}/`, lookup)).toBe('private_address')
    expect(lookup).not.toHaveBeenCalled()
  })

  it('refuses a name that resolves to a private address, even among public ones', async () => {
    expect(await refuses('https://evil.example.com', async () => [{ address: '10.0.0.8', family: 4 }])).toBe('private_address')
    expect(await refuses('https://rebind.example.com', async () => [{ address: '93.184.216.34', family: 4 }, { address: '169.254.169.254', family: 4 }])).toBe('private_address')
  })

  it('refuses a name that does not resolve', async () => {
    expect(await refuses('https://nowhere.example.com', async () => { throw new Error('ENOTFOUND') })).toBe('dns_failed')
    expect(await refuses('https://empty.example.com', async () => [])).toBe('dns_failed')
  })
})

describe('requestBody', () => {
  it('sends the input, the run and the masked recipient: no contact row, no full number, no credentials', () => {
    const body = requestBody(
      {
        workflow: { id: 'w1', slug: 'cod' },
        node: { id: 'n1', type: 'http.request', config: {}, position: { x: 0, y: 0 } },
        run: { id: 'r1', context: { trigger: { kind: 'trigger.manual', data: { order: 'JS-1' } }, vars: { a: 1 }, nodes: { reply: { text: 'yes' } } } },
        contact: { id: 'c1', phone: '+919876543210', owner_name: 'Asha', kind: 'shopper', extra: { x: 1 }, claim_token_hash: 'secret', consent_evidence: { q: 1 } },
      } as any,
      { note: 'hello' }
    )
    expect(body).toEqual({
      note: 'hello',
      workflow: { id: 'w1', slug: 'cod' },
      input: { order: 'JS-1' },
      run: { id: 'r1', workflowId: 'w1', node: 'n1', trigger: { kind: 'trigger.manual', data: { order: 'JS-1' } }, vars: { a: 1 }, nodes: { reply: { text: 'yes' } } },
      recipient: { phone: '••••3210' },
    })
    expect(JSON.stringify(body)).not.toMatch(/9876543210|secret|Asha/)
  })

  it('has an empty recipient on a run with no subject', () => {
    const body = requestBody({ workflow: { id: 'w1', slug: 's' }, node: { id: 'n' }, run: { id: 'r1', context: { trigger: { kind: 'trigger.manual', data: {} }, vars: {}, nodes: {} } }, contact: { id: '', phone: '' } } as any, {})
    expect(body.recipient).toEqual({ phone: '' })
    expect(body.input).toEqual({})
  })
})

describe('httpRequest headers', () => {
  const ctx = (config: Record<string, unknown>) =>
    ({
      config: { url: 'https://93.184.216.34/hook', ...config },
      workflow: { id: 'w1', slug: 'cod' },
      node: { id: 'n1', type: 'http.request', config: {}, position: { x: 0, y: 0 } },
      run: { id: 'r1', context: { trigger: { kind: 'trigger.event', data: {} }, vars: {}, nodes: {} } },
      contact: { id: 'c1', phone: '+919876543210', extra: {} },
    }) as any

  it('sends the headers, resolving a secret that is never logged', async () => {
    net.sent.length = 0
    resolveSecrets.mockReturnValueOnce({ N8N_TOKEN: 'sup3r-secret-value' })
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    const r: any = await withRunLog(log, () => httpRequest.execute(ctx({ headers: { 'X-Api-Key': '{{secrets.N8N_TOKEN}}', 'X-Plain': 'a' } })))
    expect(r.port).toBe('ok')
    expect(net.sent[0].opts.headers).toMatchObject({ 'x-api-key': 'sup3r-secret-value', 'x-plain': 'a' })
    expect(log.secretValues).toContain('sup3r-secret-value')
    expect(add.mock.calls[0][0]).toMatchObject({ kind: 'http', level: 'info' })
    expect(JSON.stringify(add.mock.calls)).not.toContain('sup3r-secret-value')
  })

  it('takes the error exit for a missing secret', async () => {
    resolveSecrets.mockReturnValueOnce({})
    const r: any = await httpRequest.execute(ctx({ headers: { Authorization: 'Bearer {{secrets.NOPE}}' } }))
    expect(r).toMatchObject({ port: 'error', output: { ok: false, error: 'missing_secret:NOPE' } })
  })

  it('refuses forbidden header names', async () => {
    const r: any = await httpRequest.execute(ctx({ headers: { Host: 'evil.example.com' } }))
    expect(r).toMatchObject({ port: 'error', output: { ok: false, error: 'bad_header' } })
  })
})
