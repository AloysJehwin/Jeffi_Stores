// @vitest-environment node
import { createHmac } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ getWorkflowRow: vi.fn(), getVersion: vi.fn(), verify: vi.fn(), startRun: vi.fn(), upsert: vi.fn(), findIdem: vi.fn(), waitForAnswer: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: (...a: unknown[]) => h.getWorkflowRow(...a), getVersion: (...a: unknown[]) => h.getVersion(...a), verifyWebhookToken: (...a: unknown[]) => h.verify(...a) }
})
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a), upsertWorkflowContact: (...a: unknown[]) => h.upsert(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
vi.mock('@controller/lib/outreach/workflows/webhooks', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/webhooks')>()
  return { ...real, findIdempotentRun: (...a: unknown[]) => h.findIdem(...a), waitForAnswer: (...a: unknown[]) => h.waitForAnswer(...a) }
})

import { POST } from '@controller/app/api/(public)/webhooks/outreach-workflows/[id]/route'

const ID = '7d2a0a58-1111-4222-8333-444455556666'
const graph = (config: Record<string, unknown> = {}) => ({ nodes: [{ id: 't', type: 'trigger.webhook', config, position: { x: 0, y: 0 } }], edges: [] })
const call = (raw: string, headers: Record<string, string> = {}) =>
  POST(new NextRequest(`http://localhost/api/webhooks/outreach-workflows/${ID}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-workflow-token': 'wfk_good', ...headers }, body: raw }), { params: Promise.resolve({ id: ID }) })

beforeEach(() => {
  vi.clearAllMocks()
  h.getWorkflowRow.mockResolvedValue({ id: ID, status: 'active', audience: 'lead', current_version_id: 'v1' })
  h.getVersion.mockResolvedValue({ graph: graph() })
  h.verify.mockResolvedValue(true)
  h.upsert.mockResolvedValue({ id: 'c1' })
  h.startRun.mockResolvedValue({ run: { id: 'run-1' } })
  h.findIdem.mockResolvedValue(null)
})
afterEach(() => vi.unstubAllEnvs())

describe('webhook: body cap', () => {
  it('413s a body over 256 KB without starting anything', async () => {
    const res = await call(JSON.stringify({ blob: 'x'.repeat(256 * 1024 + 10) }))
    expect(res.status).toBe(413)
    expect(h.startRun).not.toHaveBeenCalled()
  })
})

describe('webhook: generic body', () => {
  it('starts a run with no contact when the body has no phone, the whole body being the trigger data', async () => {
    const res = await call(JSON.stringify({ order: { id: 7 }, note: 'hi' }))
    expect(res.status).toBe(200)
    expect(h.upsert).not.toHaveBeenCalled()
    expect(h.startRun).toHaveBeenCalledWith({ workflowId: ID, subject: { type: 'none', id: null }, source: 'webhook', triggerData: { order: { id: 7 }, note: 'hi' } })
  })

  it('maps the phone from the configured path and keeps the whole body as data', async () => {
    h.getVersion.mockResolvedValue({ graph: graph({ phonePath: 'customer.phone' }) })
    await call(JSON.stringify({ customer: { phone: '9876543210' }, plan: 'pro' }))
    expect(h.upsert).toHaveBeenCalledWith('lead', { phone: '9876543210', name: undefined, businessName: undefined })
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ subject: { type: 'contact', id: 'c1' }, triggerData: { customer: { phone: '9876543210' }, plan: 'pro' } }))
    expect((await call(JSON.stringify({ customer: { phone: '12' } }))).status).toBe(400)
  })

  it('400s a body that is not a JSON object', async () => {
    expect((await call('[1,2]')).status).toBe(400)
    expect((await call('not json')).status).toBe(400)
  })
})

describe('webhook: Idempotency-Key', () => {
  it('passes the key as the source_ref and keeps a hash of the body in the trigger data', async () => {
    await call(JSON.stringify({ a: 1 }), { 'idempotency-key': 'abc' })
    const arg = h.startRun.mock.calls[0][0]
    expect(arg.sourceRef).toBe('idem:abc')
    expect(arg.triggerData).toMatchObject({ a: 1, _bodyHash: expect.stringMatching(/^[0-9a-f]{64}$/) })
  })

  it('answers the first run when the same key and body come again, starting nothing', async () => {
    const { createHash } = await import('node:crypto')
    const raw = JSON.stringify({ a: 1 })
    h.findIdem.mockResolvedValue({ id: 'run-0', bodyHash: createHash('sha256').update(raw).digest('hex') })
    const res = await call(raw, { 'idempotency-key': 'abc' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ runId: 'run-0', duplicate: true })
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('422s the same key with another body', async () => {
    h.findIdem.mockResolvedValue({ id: 'run-0', bodyHash: 'different' })
    const res = await call(JSON.stringify({ a: 2 }), { 'idempotency-key': 'abc' })
    expect(res.status).toBe(422)
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('finds the first run when two calls with one key race (the start is skipped as a duplicate)', async () => {
    const { createHash } = await import('node:crypto')
    const raw = JSON.stringify({ a: 1 })
    h.findIdem.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'run-0', bodyHash: createHash('sha256').update(raw).digest('hex') })
    h.startRun.mockResolvedValue({ skipped: 'duplicate_or_open' })
    const res = await call(raw, { 'idempotency-key': 'abc' })
    expect(await res.json()).toEqual({ runId: 'run-0', duplicate: true })
  })
})

describe('webhook: signature', () => {
  const sign = (raw: string) => createHmac('sha256', 'k').update(raw).digest('hex')

  it('401s a missing or wrong signature and accepts a right one in the configured header', async () => {
    vi.stubEnv('WORKFLOW_SECRET_HOOK', 'k')
    h.getVersion.mockResolvedValue({ graph: graph({ secretName: 'HOOK', signatureHeader: 'x-hub-signature-256' }) })
    const raw = JSON.stringify({ a: 1 })
    expect((await call(raw)).status).toBe(401)
    expect((await call(raw, { 'x-hub-signature-256': 'sha256=' + sign('other') })).status).toBe(401)
    expect(h.startRun).not.toHaveBeenCalled()
    expect((await call(raw, { 'x-hub-signature-256': 'sha256=' + sign(raw) })).status).toBe(200)
  })
})

describe('webhook: response mode', () => {
  beforeEach(() => h.getVersion.mockResolvedValue({ graph: graph({ responseMode: 'when_finished' }) }))

  it('answers with what a Respond to webhook step set', async () => {
    h.waitForAnswer.mockResolvedValue({ settled: true, answer: { status: 'running', outcome: null, respond: { status: 201, headers: { 'x-a': '1' }, body: { id: 5 } } } })
    const res = await call(JSON.stringify({ a: 1 }))
    expect(res.status).toBe(201)
    expect(res.headers.get('x-a')).toBe('1')
    expect(await res.json()).toEqual({ id: 5 })
  })

  it('answers with the run state when it finished without responding, and 202 when it is still going', async () => {
    h.waitForAnswer.mockResolvedValueOnce({ settled: true, answer: { status: 'completed', outcome: 'done', respond: null } })
    expect(await (await call(JSON.stringify({ a: 1 }))).json()).toEqual({ runId: 'run-1', status: 'completed', outcome: 'done' })
    h.waitForAnswer.mockResolvedValueOnce({ settled: false, answer: { status: 'waiting', outcome: null, respond: null } })
    const res = await call(JSON.stringify({ a: 1 }))
    expect(res.status).toBe(202)
    expect((await res.json()).runId).toBe('run-1')
  })
})
