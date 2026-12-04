// @vitest-environment node
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), emit: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/engine/events', () => ({ emitWorkflowEvent: (...a: unknown[]) => h.emit(...a) }))

import {
  bodyHash, captureSample, findIdempotentRun, MAX_BODY_BYTES, newResumeToken, pickHeaders, readCappedBody, readPath, readRunAnswer, resumeByToken, safeResponseHeaders, setListening, verifySignature, waitForAnswer,
} from '@controller/lib/outreach/workflows/webhooks'
import { messageMatches, startMessageTriggeredRuns } from '@controller/lib/outreach/workflows/nodes/triggers'
import { waitWebhook, webhookRespond } from '@controller/lib/outreach/workflows/nodes/webhook'

const req = (body: string, headers: Record<string, string> = {}) => new Request('http://localhost/x', { method: 'POST', body, headers })

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllEnvs())

describe('readCappedBody', () => {
  it('reads a body within the cap', async () => {
    expect(await readCappedBody(req('{"a":1}'))).toBe('{"a":1}')
    expect(await readCappedBody(new Request('http://localhost/x', { method: 'POST' }))).toBe('')
  })

  it('refuses one over 256 KB, by its declared length or by what the stream carries', async () => {
    expect(MAX_BODY_BYTES).toBe(256 * 1024)
    expect(await readCappedBody(req('x'.repeat(MAX_BODY_BYTES + 1)))).toBeNull()
    expect(await readCappedBody(req('x'.repeat(100), { 'content-length': String(MAX_BODY_BYTES + 5) }))).toBeNull()
    expect(await readCappedBody(req('x'.repeat(50)), 10)).toBeNull()
  })
})

describe('verifySignature', () => {
  const sign = (key: string, raw: string) => createHmac('sha256', key).update(raw).digest('hex')

  it('accepts the hex HMAC-SHA256 of the raw body, with or without a sha256= prefix', () => {
    vi.stubEnv('WORKFLOW_SECRET_N8N_HOOK', 'k')
    expect(verifySignature('N8N_HOOK', sign('k', '{"a":1}'), '{"a":1}')).toBe(true)
    expect(verifySignature('N8N_HOOK', `sha256=${sign('k', '{"a":1}').toUpperCase()}`, '{"a":1}')).toBe(true)
  })

  it('refuses a wrong, missing or malformed signature, a changed body, and a secret that is not set', () => {
    vi.stubEnv('WORKFLOW_SECRET_N8N_HOOK', 'k')
    expect(verifySignature('N8N_HOOK', sign('other', '{"a":1}'), '{"a":1}')).toBe(false)
    expect(verifySignature('N8N_HOOK', sign('k', '{"a":1}'), '{"a":2}')).toBe(false)
    expect(verifySignature('N8N_HOOK', null, '{}')).toBe(false)
    expect(verifySignature('N8N_HOOK', 'zz', '{}')).toBe(false)
    expect(verifySignature('UNSET_ONE', sign('k', '{}'), '{}')).toBe(false)
    expect(verifySignature('bad name', sign('k', '{}'), '{}')).toBe(false)
  })
})

describe('small helpers', () => {
  it('readPath reads dotted paths and tolerates gaps', () => {
    expect(readPath({ customer: { phone: '98' } }, 'customer.phone')).toBe('98')
    expect(readPath({ a: [{ b: 1 }] }, 'a.0.b')).toBe(1)
    expect(readPath({ a: 1 }, 'a.b.c')).toBeUndefined()
  })

  it('tokens are 32 random url-safe bytes and bodies hash to sha256', () => {
    const t = newResumeToken()
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(newResumeToken()).not.toBe(t)
    expect(bodyHash('a')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('keeps a few request headers and never the credentials', () => {
    expect(pickHeaders(new Headers({ 'content-type': 'application/json', 'x-workflow-token': 'secret', 'x-signature': 'abc', authorization: 'Bearer x', 'x-request-id': 'r1' }))).toEqual({ 'content-type': 'application/json', 'x-request-id': 'r1' })
  })

  it('drops response headers that could do harm', () => {
    expect(safeResponseHeaders({ 'X-Thing': 'a', 'Set-Cookie': 'x=1', 'content-length': '5', 'bad name': 'v', 'x-multi': 'a\r\nb', n: 3 })).toEqual({ 'x-thing': 'a', n: '3' })
    expect(safeResponseHeaders('nope')).toEqual({})
  })
})

describe('idempotency and the test window', () => {
  it('finds the run a key started, with its body hash', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'r1', body_hash: 'abc' }] }).mockResolvedValueOnce({ rows: [] })
    expect(await findIdempotentRun('w1', 'k1')).toEqual({ id: 'r1', bodyHash: 'abc' })
    expect(h.query.mock.calls[0][1]).toEqual(['w1', 'idem:k1'])
    expect(await findIdempotentRun('w1', 'k2')).toBeNull()
  })

  it('opens a two-minute window, closes it, and captures one call only while it is open', async () => {
    const now = new Date('2026-12-05T10:00:00Z')
    h.query.mockResolvedValue({ rows: [{ id: 'w1' }] })
    expect(await setListening('w1', true, now)).toBe('2026-12-05T10:02:00.000Z')
    expect(await setListening('w1', false, now)).toBeNull()
    expect(await captureSample('w1', { body: { a: 1 }, headers: {} }, now)).toBe(true)
    expect(String(h.query.mock.calls.at(-1)![0])).toContain('test_listen_until > $3')
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await captureSample('w1', { body: {}, headers: {} }, now)).toBe(false)
  })
})

describe('resumeByToken', () => {
  it('delivers the call through the inbox for the run waiting on the token, once', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'r1', subject_type: 'none', subject_id: null }] })
    h.emit.mockResolvedValue({ resumed: 1 })
    const token = newResumeToken()
    expect(await resumeByToken(token, { ok: true }, { 'content-type': 'application/json' })).toEqual({ found: true, runId: 'r1', resumed: true })
    expect(h.emit).toHaveBeenCalledWith({ kind: 'webhook', subjectType: 'none', subjectId: null, data: { token, body: { ok: true }, headers: { 'content-type': 'application/json' } }, dedupeKey: `resume:${token}` })
  })

  it('says not found once the wait is gone, or for a token of the wrong shape', async () => {
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await resumeByToken(newResumeToken(), {}, {})).toEqual({ found: false })
    expect(await resumeByToken('short', {}, {})).toEqual({ found: false })
    expect(h.emit).not.toHaveBeenCalled()
  })

  it('reports a busy run as not yet resumed', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'r1', subject_type: 'contact', subject_id: 'c1' }] })
    h.emit.mockResolvedValue({ resumed: 0 })
    expect(await resumeByToken(newResumeToken(), null, {})).toMatchObject({ found: true, resumed: false })
  })
})

describe('answering the caller', () => {
  const graph = { nodes: [{ id: 'resp', type: 'webhook.respond', config: {}, position: { x: 0, y: 0 } }], edges: [] }

  it('reads the webhook.respond node output off the run', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ status: 'running', outcome: null, nodes: { resp: { responded: true, status: 201, headers: { 'X-A': '1', 'set-cookie': 'x' }, body: { id: 5 } } }, graph }] })
    expect(await readRunAnswer('r1')).toEqual({ status: 'running', outcome: null, respond: { status: 201, headers: { 'x-a': '1' }, body: { id: 5 } } })
  })

  it('waits until the run ends or responds, and gives up after the wait', async () => {
    h.query
      .mockResolvedValueOnce({ rows: [{ status: 'running', outcome: null, nodes: {}, graph }] })
      .mockResolvedValueOnce({ rows: [{ status: 'completed', outcome: 'done', nodes: {}, graph }] })
    const done = await waitForAnswer('r1', 5_000, 1)
    expect(done.settled).toBe(true)
    expect(done.answer?.outcome).toBe('done')
    h.query.mockResolvedValue({ rows: [{ status: 'waiting', outcome: null, nodes: {}, graph }] })
    expect((await waitForAnswer('r1', 5, 2)).settled).toBe(false)
  })
})

describe('wait.webhook and webhook.respond', () => {
  const ctx = (config: Record<string, unknown>) => ({ config, now: new Date('2026-12-05T10:00:00Z') }) as any

  it('parks on a random token in the match with a timeout and shows the resume URL', async () => {
    vi.stubEnv('PLATFORM_ROOT_DOMAIN', 'jeffistores.in')
    const r: any = await waitWebhook.execute(ctx({ timeoutMinutes: 30 }))
    expect(r.kind).toBe('wait')
    expect(r.wait.event).toBe('webhook')
    expect(r.wait.match.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(r.wait.timeoutAt).toBe('2026-12-05T10:30:00.000Z')
    expect(r.output.resumeUrl).toBe(`https://jeffistores.in/api/webhooks/outreach-workflows/resume/${r.wait.match.token}`)
  })

  it('takes the out exit with the body as output, and timeout otherwise', async () => {
    const ev = { kind: 'webhook', subjectType: 'none', subjectId: null, data: { token: 't', body: { plan: 'pro' }, headers: { 'content-type': 'application/json' } } } as any
    expect(await waitWebhook.resume!({} as any, ev)).toEqual({ port: 'out', output: { plan: 'pro', body: { plan: 'pro' }, headers: { 'content-type': 'application/json' } } })
    expect(await waitWebhook.resume!({} as any, { ...ev, data: { token: 't', body: 'plain text' } })).toEqual({ port: 'out', output: { body: 'plain text', headers: {} } })
    expect(await waitWebhook.resume!({} as any, 'timeout')).toEqual({ port: 'timeout', output: { timedOut: true } })
  })

  it('respond records status, headers and a JSON or text body, and clamps a bad status', async () => {
    expect(await webhookRespond.execute(ctx({ status: 202, headers: { 'x-a': '1' }, body: '{"ok":true}' }))).toEqual({ kind: 'next', port: 'out', output: { responded: true, status: 202, headers: { 'x-a': '1' }, body: { ok: true } } })
    expect(await webhookRespond.execute(ctx({ status: 42, body: 'hi' }))).toMatchObject({ output: { status: 200, body: 'hi' } })
  })
})

describe('trigger.message', () => {
  it('matches any message, keywords it contains or starts with, and a regex, case ignored', () => {
    expect(messageMatches({ match: 'any' }, 'whatever')).toBe(true)
    expect(messageMatches(undefined, 'whatever')).toBe(true)
    expect(messageMatches({ match: 'contains', pattern: 'price, cost' }, 'What is the PRICE?')).toBe(true)
    expect(messageMatches({ match: 'contains', pattern: 'price' }, 'hello')).toBe(false)
    expect(messageMatches({ match: 'contains', pattern: '' }, 'hello')).toBe(false)
    expect(messageMatches({ match: 'starts_with', pattern: 'join' }, ' Join now')).toBe(true)
    expect(messageMatches({ match: 'starts_with', pattern: 'join' }, 'please join')).toBe(false)
    expect(messageMatches({ match: 'regex', pattern: '^order #\\d+$' }, 'Order #123')).toBe(true)
    expect(messageMatches({ match: 'regex', pattern: '(' }, 'x')).toBe(false)
  })

  it('starts a run per matching workflow with the message as trigger data and a per-message source_ref', async () => {
    const start = vi.fn().mockResolvedValue({ run: { id: 'r1' } })
    vi.doMock('@controller/lib/outreach/workflows/runs', () => ({ startRun: start }))
    h.query.mockResolvedValueOnce({
      rows: [
        { id: 'w1', graph: { nodes: [{ id: 't', type: 'trigger.message', config: { match: 'contains', pattern: 'hi' } }] } },
        { id: 'w2', graph: { nodes: [{ id: 't', type: 'trigger.message', config: { match: 'contains', pattern: 'bye' } }] } },
      ],
    })
    const n = await startMessageTriggeredRuns({ id: 'c1', phone: '+919876543210', kind: 'lead' } as any, { text: 'hi there', messageId: 'wamid.1' })
    expect(n).toBe(1)
    expect(start).toHaveBeenCalledTimes(1)
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ workflowId: 'w1', subject: { type: 'contact', id: 'c1' }, source: 'message', sourceRef: 'msg:wamid.1', triggerData: expect.objectContaining({ text: 'hi there', messageId: 'wamid.1' }) }))
    vi.doUnmock('@controller/lib/outreach/workflows/runs')
  })
})
