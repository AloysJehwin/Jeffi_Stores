import { describe, it, expect, vi, afterEach } from 'vitest'
import { Bulkhead } from '../src/bulkhead'
import { backoffMs, isRepeatable, retryAfterMs } from '../src/retry'
import { DEFAULT_POLICY, isDisabled, policyFor } from '../src/policies'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('Bulkhead', () => {
  it('hands a freed slot to the next in line and refuses past the queue', async () => {
    const b = new Bulkhead('x')
    const first = b.tryAcquire(1)!
    expect(b.tryAcquire(1)).toBeNull()
    const waiting = b.wait(1, 1000)
    expect(b.queued).toBe(1)
    await expect(b.wait(1, 1000)).rejects.toMatchObject({ code: 'EBULKHEAD', reason: 'bulkhead_full' })
    first()
    first()
    const second = await waiting
    expect(b.active).toBe(1)
    second()
    expect(b.active).toBe(0)
  })

  it('gives up on a queued call after the wait limit', async () => {
    vi.useFakeTimers()
    const b = new Bulkhead('x')
    b.tryAcquire(1)
    const refused = expect(b.wait(5, 100)).rejects.toMatchObject({ code: 'EBULKHEAD' })
    await vi.advanceTimersByTimeAsync(100)
    await refused
    expect(b.queued).toBe(0)
  })

  it('leaves the queue when the caller aborts', async () => {
    const b = new Bulkhead('x')
    b.tryAcquire(1)
    const ctrl = new AbortController()
    const waiting = b.wait(5, 0, ctrl.signal)
    ctrl.abort(new Error('gone'))
    await expect(waiting).rejects.toThrow('gone')
    expect(b.queued).toBe(0)
    await expect(b.wait(5, 0, ctrl.signal)).rejects.toThrow('gone')
  })
})

describe('retry rules', () => {
  it('repeats reads and keyed writes only', () => {
    expect(isRepeatable({})).toBe(true)
    expect(isRepeatable({ method: 'head' })).toBe(true)
    expect(isRepeatable({ method: 'POST' })).toBe(false)
    expect(isRepeatable({ method: 'DELETE' })).toBe(false)
    expect(isRepeatable({ method: 'POST', headers: { 'Idempotency-Key': 'k' } })).toBe(true)
    expect(isRepeatable({ method: 'POST', headers: [['x-idempotency-key', 'k']] })).toBe(true)
    expect(isRepeatable({ method: 'POST', headers: new Headers({ 'idempotency-key': 'k' }) })).toBe(true)
    expect(isRepeatable({ method: 'POST' }, true)).toBe(true)
    expect(isRepeatable({ method: 'GET' }, false)).toBe(false)
    expect(isRepeatable({ method: 'PUT', body: new ReadableStream() }, true)).toBe(false)
  })

  it('reads Retry-After as seconds or a date', () => {
    expect(retryAfterMs('2')).toBe(2000)
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6_000)
    expect(retryAfterMs('soon')).toBeNull()
    expect(retryAfterMs(null)).toBeNull()
  })

  it('backs off exponentially with full jitter, capped', () => {
    expect(backoffMs(0, 100, 1000, () => 1)).toBe(100)
    expect(backoffMs(2, 100, 1000, () => 1)).toBe(400)
    expect(backoffMs(9, 100, 1000, () => 1)).toBe(1000)
    expect(backoffMs(3, 100, 1000, () => 0)).toBe(0)
  })
})

describe('policies', () => {
  it('layers the table and the call over the defaults; "name:part" uses "name"', () => {
    expect(policyFor('nobody')).toEqual(DEFAULT_POLICY)
    expect(policyFor('messaging').timeoutMs).toBe(60_000)
    expect(policyFor('delhivery:rate').timeoutMs).toBe(20_000)
    expect(policyFor('delhivery:book').timeoutMs).toBe(60_000)
    expect(policyFor('delhivery', { timeoutMs: 5, retries: undefined })).toMatchObject({ timeoutMs: 5, retries: 1 })
  })

  it('counts server errors as failures, not refusals or rate limits', () => {
    expect(DEFAULT_POLICY.fails(500)).toBe(true)
    expect(DEFAULT_POLICY.fails(429)).toBe(false)
    expect(DEFAULT_POLICY.fails(501)).toBe(false)
    expect(policyFor('ai-gateway:chat').fails(503)).toBe(false)
  })

  it('lets env override a target and one part of it', () => {
    vi.stubEnv('RESILIENCE_META_GRAPH_TIMEOUT_MS', '5000')
    vi.stubEnv('RESILIENCE_META_GRAPH_OPEN_MS', '1000')
    vi.stubEnv('RESILIENCE_META_GRAPH_MANAGE_RETRIES', '0')
    vi.stubEnv('RESILIENCE_META_GRAPH_MANAGE_BREAKER', 'off')
    vi.stubEnv('RESILIENCE_META_GRAPH_MAX_CONCURRENT', 'lots')
    expect(policyFor('meta-graph', { timeoutMs: 1 })).toMatchObject({ timeoutMs: 5000, retries: 1, maxConcurrent: 64, breaker: { openMs: 1000 } })
    expect(policyFor('meta-graph:manage')).toMatchObject({ timeoutMs: 5000, retries: 0, breaker: false })
  })

  it('can be switched off everywhere, for a target, or for one part', () => {
    expect(isDisabled('razorpay:test')).toBe(false)
    vi.stubEnv('RESILIENCE_RAZORPAY_TEST_DISABLED', '1')
    expect(isDisabled('razorpay:test')).toBe(true)
    expect(isDisabled('razorpay')).toBe(false)
    vi.stubEnv('RESILIENCE_RAZORPAY_DISABLED', '1')
    expect(isDisabled('razorpay')).toBe(true)
    vi.stubEnv('RESILIENCE_DISABLED', '1')
    expect(isDisabled('anything')).toBe(true)
  })
})
