import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }))

import { installHttpCapture } from '@controller/lib/outreach/workflows/http-capture'
import { RunLogger, withRunLog } from '@controller/lib/outreach/workflows/run-log'

const realFetch = globalThis.fetch
const MARK = Symbol.for('workflow.httpCapture')

afterEach(() => {
  globalThis.fetch = realFetch
  delete (globalThis as any)[MARK]
})

const install = (impl: (...a: any[]) => Promise<Response>) => {
  const stub = vi.fn(impl)
  globalThis.fetch = stub as any
  delete (globalThis as any)[MARK]
  installHttpCapture()
  return stub
}

describe('installHttpCapture', () => {
  it('passes straight through outside a run', async () => {
    const stub = install(async () => new Response('ok'))
    const res = await fetch('https://api.example.com/x')
    expect(await res.text()).toBe('ok')
    expect(stub).toHaveBeenCalledTimes(1)
  })

  it('logs status, redacted auth header and masked phone inside a run', async () => {
    install(async () => new Response(JSON.stringify({ phone: '+919876543210', token: 'abc' }), { status: 404, headers: { 'content-type': 'application/json' } }))
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    const res = await withRunLog(log, () => fetch('https://api.example.com/x?api_key=k', { method: 'POST', headers: { Authorization: 'Bearer s3cr3t-value' }, body: JSON.stringify({ to: '+919876543210' }) }))
    expect(res.status).toBe(404)
    await log.flush()
    const line = add.mock.calls[0][0] as any
    expect(line).toMatchObject({ level: 'warn', kind: 'http', message: 'POST api.example.com/x → 404' })
    expect(line.data.request.headers.authorization).toBe('[redacted]')
    expect(line.data.url).toContain('api_key=[redacted]')
    expect(JSON.stringify(line.data)).not.toMatch(/9876543210|s3cr3t/)
    expect(JSON.stringify(line.data.response.body)).toContain('••••3210')
  })

  it('logs a thrown fetch as an error and rethrows', async () => {
    install(async () => {
      throw new Error('boom')
    })
    const log = new RunLogger('r1', 'w1')
    const add = vi.spyOn(log, 'add')
    await expect(withRunLog(log, () => fetch('https://api.example.com/y'))).rejects.toThrow('boom')
    expect(add.mock.calls[0][0]).toMatchObject({ level: 'error', kind: 'http', message: 'GET api.example.com/y failed' })
  })
})
