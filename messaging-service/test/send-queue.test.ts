import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { query, deliver } = vi.hoisted(() => ({
  query: vi.fn(),
  deliver: { callProvider: vi.fn(), markSent: vi.fn(), markFailed: vi.fn() },
}))
vi.mock('../src/db.js', () => ({ db: { query }, q: vi.fn(), one: vi.fn() }))
vi.mock('../src/queue/deliver.js', () => deliver)

import { isTransient } from '../src/queue/classify'
import { claimDispatch, dedupeKeyOf, errorText, finishDispatch, queueRetry, releaseDispatch, retryEligible, RETRY_DELAYS_MS } from '../src/queue/dispatch'
import { pruneDispatch, runRetries, startRetryWorker, stopRetryWorker } from '../src/queue/worker'

const req = (over: object = {}) => ({ channel: 'sms', to: '+911234567890', template: 'order/shipped', variables: { a: '1' }, ...over }) as any
const err = (message: string, extra: object) => Object.assign(new Error(message), extra)

beforeEach(() => {
  vi.clearAllMocks()
  query.mockResolvedValue({ rows: [] })
})
afterEach(() => {
  delete process.env.MESSAGING_SEND_RETRY
  delete process.env.MESSAGING_DEDUPE_BATCH
  delete process.env.MESSAGING_API_ONLY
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

describe('dispatch fallbacks', () => {
  it('keys and gates a request with no template or variables', () => {
    process.env.MESSAGING_SEND_RETRY = '1'
    const sparse = { channel: 'email', to: 'a@b.co', body: 'hi', subject: 'Hello' } as any
    expect(dedupeKeyOf('b1', sparse)).toMatch(/^batch:/)
    expect(dedupeKeyOf('b1', sparse)).not.toBe(dedupeKeyOf('b1', { ...sparse, subject: 'Other' }))
    expect(retryEligible({}, sparse)).toBe(true)
    expect(retryEligible({}, { ...sparse, metadata: { kind: 'otp' } })).toBe(false)
    expect(retryEligible({}, { ...sparse, variables: { otp: '1234' } })).toBe(false)
  })

  it('names an error from anything thrown', () => {
    expect(errorText('plain')).toBe('plain')
    expect(errorText(null)).toBe('null')
    expect(errorText(new Error('x'.repeat(600)))).toHaveLength(500)
  })

  it('reports a duplicate whose message is not recorded yet', async () => {
    query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] })
    expect(await claimDispatch('t', 'k')).toEqual({ kind: 'duplicate', messageId: null })
  })
})

describe('dispatch rows when the database fails', () => {
  const claim = { tenantId: 't', key: 'k', owner: 'o' }
  it('settling and releasing only log; queueing reports false', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    query.mockRejectedValue(new Error('db down'))
    await expect(finishDispatch(claim, 'sent')).resolves.toBeUndefined()
    await expect(releaseDispatch(claim)).resolves.toBeUndefined()
    expect(await queueRetry(claim, { id: 'm1', channel: 'sms' } as any, 'busy', 30_000)).toBe(false)
    expect(log).toHaveBeenCalledTimes(3)
    log.mockRestore()
  })
})

describe('retry worker edges', () => {
  const scope = { tenantId: null, skipStoreTenants: false }
  const respond = (attempts: number, o: { stamp?: boolean; requeue?: boolean; lost?: string[] } = {}) =>
    query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('SKIP LOCKED')
        ? [{ tenant_id: 't', dedupe_key: 'k', owner: 'o', attempts, job: { id: 'm1', channel: 'sms' } }]
        : sql.includes("status = 'unknown'")
          ? (o.lost ?? []).map(message_id => ({ message_id }))
          : sql.includes('provider_called_at = now()')
            ? (o.stamp === false ? [] : [{ id: '1' }])
            : sql.includes("status = 'retry', job")
              ? (o.requeue === false ? [] : [{ id: '1' }])
              : [],
    }))
  const settled = () => query.mock.calls.find(c => String(c[0]).includes('SET status = $4'))?.[1]?.[3]

  it('marks sends lost in a restart on their messages, and never resends them', async () => {
    respond(2, { lost: ['m9'] })
    deliver.callProvider.mockResolvedValue({ provider: 'aws', ref: 'r' })
    await runRetries(async () => null, scope)
    const mark = query.mock.calls.find(c => String(c[0]).includes('UPDATE messages SET error'))
    expect(mark?.[1]).toEqual([['m9']])
  })

  it('gives up without calling the provider once retries kept being interrupted', async () => {
    respond(RETRY_DELAYS_MS.length + 2)
    await runRetries(async () => null, scope)
    expect(deliver.callProvider).not.toHaveBeenCalled()
    expect(deliver.markFailed).toHaveBeenCalled()
    expect(settled()).toBe('failed')
  })

  it('leaves a send alone when its key now belongs to another worker', async () => {
    respond(2, { stamp: false })
    await runRetries(async () => null, scope)
    expect(deliver.callProvider).not.toHaveBeenCalled()
    expect(settled()).toBeUndefined()
  })

  it('fails a send the provider refused outright', async () => {
    respond(2)
    deliver.callProvider.mockRejectedValue(err('bad number', { status: 400, code: 21211 }))
    await runRetries(async () => null, scope)
    expect(deliver.markFailed).toHaveBeenCalled()
    expect(settled()).toBe('failed')
  })

  it('dead-letters a busy send that cannot be queued again', async () => {
    respond(2, { requeue: false })
    deliver.callProvider.mockRejectedValue(err('busy', { status: 503 }))
    await runRetries(async () => null, scope)
    expect(deliver.markFailed).toHaveBeenCalled()
    expect(settled()).toBe('dead')
  })

  it('keeps going when failing a send itself fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    respond(2)
    deliver.callProvider.mockRejectedValue(err('bad number', { status: 400, code: 21211 }))
    deliver.markFailed.mockRejectedValueOnce(new Error('db down'))
    expect(await runRetries(async () => null, scope)).toBe(1)
    expect(log).toHaveBeenCalledWith('send retry failed:', 'db down')
    log.mockRestore()
  })

  it('prunes old keys within the scope', async () => {
    await pruneDispatch(scope)
    expect(String(query.mock.calls[0][0])).toContain('DELETE FROM message_dispatch')
  })

  it('does not start with retries off, on an API-only replica, or under tests', () => {
    expect(startRetryWorker(async () => null)).toBe(stopRetryWorker)
    process.env.MESSAGING_SEND_RETRY = '1'
    process.env.MESSAGING_API_ONLY = '1'
    expect(startRetryWorker(async () => null)).toBe(stopRetryWorker)
    delete process.env.MESSAGING_API_ONLY
    expect(startRetryWorker(async () => null)).toBe(stopRetryWorker)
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
