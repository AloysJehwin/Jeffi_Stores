import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { query, deliver } = vi.hoisted(() => ({
  query: vi.fn(),
  deliver: { callProvider: vi.fn(), markSent: vi.fn(), markFailed: vi.fn() },
}))
vi.mock('../src/db.js', () => ({ db: { query }, q: vi.fn(), one: vi.fn() }))
vi.mock('../src/queue/deliver.js', () => deliver)

import { isTransient } from '../src/queue/classify'
import { claimDispatch, dedupeKeyOf, retryEligible, RETRY_DELAYS_MS } from '../src/queue/dispatch'
import { runRetries, stopRetryWorker } from '../src/queue/worker'

const req = (over: object = {}) => ({ channel: 'sms', to: '+911234567890', template: 'order/shipped', variables: { a: '1' }, ...over }) as any
const err = (message: string, extra: object) => Object.assign(new Error(message), extra)

beforeEach(() => {
  vi.clearAllMocks()
  query.mockResolvedValue({ rows: [] })
})
afterEach(() => {
  delete process.env.MESSAGING_SEND_RETRY
  delete process.env.MESSAGING_DEDUPE_BATCH
})

describe('isTransient', () => {
  it('retries only what the provider certainly did not take', () => {
    for (const e of [
      err('slow down', { status: 429 }),
      err('busy', { $metadata: { httpStatusCode: 503 } }),
      err('throttled', { name: 'ThrottlingException' }),
      err('fetch failed', { cause: { code: 'ECONNREFUSED' } }),
      err('later', { responseCode: 451 }),
      err('rate', { status: 400, code: 130429 }),
      err('open', { code: 'EOPENBREAKER' }),
    ]) expect(isTransient(e), e.message).toBe(true)
    for (const e of [
      err('server error', { status: 500 }),
      err('gateway', { status: 502 }),
      err('The operation was aborted due to timeout', { name: 'TimeoutError' }),
      err('reset', { code: 'ECONNRESET' }),
      err('bad number', { status: 400, code: 21211 }),
    ]) expect(isTransient(e), e.message).toBe(false)
  })
})

describe('dedupe keys and eligibility', () => {
  it('honours the caller key, and derives one for batch items only when switched on', () => {
    expect(dedupeKeyOf(undefined, req({ metadata: { dedupe_key: 'api:1' } }))).toBe('api:1')
    expect(dedupeKeyOf('b1', req())).toBeNull()
    process.env.MESSAGING_DEDUPE_BATCH = '1'
    expect(dedupeKeyOf(undefined, req())).toBeNull()
    expect(dedupeKeyOf('b1', req())).toBe(dedupeKeyOf('b1', req()))
    expect(dedupeKeyOf('b1', req())).not.toBe(dedupeKeyOf('b1', req({ variables: { a: '2' } })))
  })

  it('never queues codes, batches or staff sends', () => {
    expect(retryEligible({}, req())).toBe(false)
    process.env.MESSAGING_SEND_RETRY = '1'
    expect(retryEligible({}, req())).toBe(true)
    expect(retryEligible({ batchId: 'b' }, req())).toBe(false)
    expect(retryEligible({ senderTenant: 's' }, req())).toBe(false)
    expect(retryEligible({}, req({ template: 'otp/verify' }))).toBe(false)
    expect(retryEligible({}, req({ metadata: { retry: false } }))).toBe(false)
  })
})

describe('claimDispatch', () => {
  it('claims, reports a duplicate, or steps aside', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: '1' }] })
    expect((await claimDispatch('t', 'k')).kind).toBe('claimed')
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ message_id: 'm1' }] })
    expect(await claimDispatch('t', 'k')).toEqual({ kind: 'duplicate', messageId: 'm1' })
    query.mockRejectedValueOnce(new Error('no table'))
    expect((await claimDispatch('t', 'k')).kind).toBe('unavailable')
  })
})

describe('runRetries', () => {
  const scope = { tenantId: null, skipStoreTenants: false }
  const run = async (attempts: number) => {
    query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('SKIP LOCKED')
        ? [{ tenant_id: 't', dedupe_key: 'k', owner: 'o', attempts, job: { id: 'm1', channel: 'sms' } }]
        : sql.includes('provider_called_at = now()') ? [{ id: '1' }] : sql.includes("status = 'retry', job") ? [{ id: '1' }] : [],
    }))
    await runRetries(async () => null, scope)
    return query.mock.calls.map(c => String(c[0]))
  }
  const settled = () => query.mock.calls.find(c => String(c[0]).includes('SET status = $4'))?.[1]?.[3]

  it('sends and settles a queued message', async () => {
    deliver.callProvider.mockResolvedValue({ provider: 'aws', ref: 'r' })
    await run(2)
    expect(deliver.markSent).toHaveBeenCalled()
    expect(settled()).toBe('sent')
  })

  it('queues again while attempts remain, then dead-letters and refunds', async () => {
    deliver.callProvider.mockRejectedValue(err('busy', { status: 503 }))
    const calls = await run(2)
    expect(calls.some(s => s.includes("status = 'retry', job"))).toBe(true)
    expect(deliver.markFailed).not.toHaveBeenCalled()

    query.mockClear()
    await run(RETRY_DELAYS_MS.length + 1)
    expect(deliver.markFailed).toHaveBeenCalled()
    expect(settled()).toBe('dead')
  })

  it('does not refund a message the provider accepted', async () => {
    deliver.callProvider.mockResolvedValue({ provider: 'aws', ref: 'r' })
    deliver.markSent.mockRejectedValueOnce(new Error('db down'))
    await run(2)
    expect(deliver.markFailed).not.toHaveBeenCalled()
    expect(settled()).toBe('sent')
  })

  // Last: stopping is for the life of the process.
  it('starts nothing once stopping', async () => {
    await stopRetryWorker()
    await run(2)
    expect(deliver.callProvider).not.toHaveBeenCalled()
  })
})
