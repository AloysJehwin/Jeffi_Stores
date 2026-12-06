import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import {
  execute,
  isRejected,
  resetResilience,
  resilienceSnapshot,
  resilientFetch,
  setDependencyRecorder,
  setResilienceHooks,
  setResilienceLogger,
  type DependencyEvent,
} from '../src'

const reply = (status: number, headers: Record<string, string> = {}) => new Response('x', { status, headers })
const TRIP = { windowMs: 10_000, minRequests: 2, failures: 2, ratio: 0.5, openMs: 10_000 }
const FAST = { retryBaseMs: 0 }
/** A call that only ends when its signal aborts. */
const hang = (signal?: AbortSignal | null) => new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }))

let fetchMock: Mock
let events: DependencyEvent[]

beforeEach(() => {
  resetResilience()
  events = []
  setResilienceLogger(() => {})
  setDependencyRecorder(e => events.push(e))
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  resetResilience()
})

describe('resilientFetch retries', () => {
  it('retries a read that was answered with a retriable status', async () => {
    fetchMock.mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(200))
    const res = await resilientFetch('svc', 'http://x', undefined, FAST)
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(events.map(e => e.kind)).toEqual(['call', 'retry', 'call'])
  })

  it('never repeats a write unless it carries an idempotency key', async () => {
    fetchMock.mockImplementation(async () => reply(503))
    expect((await resilientFetch('svc', 'http://x', { method: 'POST' }, FAST)).status).toBe(503)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await resilientFetch('svc', 'http://x', { method: 'POST', headers: { 'Idempotency-Key': 'k' } }, FAST)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('waits out a short Retry-After and gives up on a long one', async () => {
    fetchMock.mockResolvedValueOnce(reply(429, { 'retry-after': '0' })).mockResolvedValueOnce(reply(200))
    expect((await resilientFetch('svc', 'http://x')).status).toBe(200)
    fetchMock.mockResolvedValueOnce(reply(429, { 'retry-after': '60' }))
    expect((await resilientFetch('svc', 'http://x')).status).toBe(429)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('throws the network error once the attempts are used up', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    await expect(resilientFetch('svc', 'http://x', undefined, FAST)).rejects.toThrow('fetch failed')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('answers with the fallback instead of the error', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    const res = await resilientFetch('svc', 'http://x', { method: 'POST' }, { fallback: () => reply(299) })
    expect(res.status).toBe(299)
  })
})

describe('resilientFetch timeouts', () => {
  it('cuts off a call that does not answer', async () => {
    const timedOut = vi.fn()
    setResilienceHooks({ onTimeout: timedOut })
    fetchMock.mockImplementation((_u, init) => hang(init.signal))
    await expect(resilientFetch('svc', 'http://x', undefined, { timeoutMs: 10, retries: 0 })).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(timedOut).toHaveBeenCalledWith(expect.objectContaining({ target: 'svc' }))
  })

  it('stops timing a stream once the response has started', async () => {
    fetchMock.mockResolvedValue(reply(200))
    await resilientFetch('svc', 'http://x', undefined, { timeoutMs: 5, timeoutScope: 'headers' })
    await new Promise(r => setTimeout(r, 15))
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false)
  })

  it('does not blame the dependency when the caller gives up', async () => {
    fetchMock.mockImplementation((_u, init) => hang(init.signal))
    for (let i = 0; i < 3; i++) {
      const ctrl = new AbortController()
      const call = resilientFetch('svc', 'http://x', { signal: ctrl.signal }, { breaker: TRIP })
      ctrl.abort()
      await expect(call).rejects.toMatchObject({ name: 'AbortError' })
    }
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(resilienceSnapshot()).toContainEqual(expect.objectContaining({ target: 'svc', state: 'closed' }))
  })

  it("counts the call site's own timer as the dependency being slow", async () => {
    fetchMock.mockImplementation((_u, init) => hang(init.signal))
    for (let i = 0; i < 2; i++) {
      await expect(resilientFetch('svc', 'http://x', { signal: AbortSignal.timeout(5) }, { timeoutMs: 0, retries: 0, breaker: TRIP })).rejects.toMatchObject({ name: 'TimeoutError' })
    }
    expect(resilienceSnapshot()[0].state).toBe('open')
  })
})

describe('breaker and bulkhead through resilientFetch', () => {
  it('opens on server errors and then refuses without calling, like a network failure', async () => {
    const changed = vi.fn()
    setResilienceHooks({ onStateChange: changed })
    fetchMock.mockImplementation(async () => reply(500))
    await resilientFetch('svc', 'http://x', { method: 'POST' }, { breaker: TRIP })
    await resilientFetch('svc', 'http://x', { method: 'POST' }, { breaker: TRIP })
    const err = await resilientFetch('svc', 'http://x', undefined, { breaker: TRIP }).catch(e => e)
    expect(err).toBeInstanceOf(TypeError)
    expect(err).toMatchObject({ code: 'ECIRCUITOPEN', cause: { code: 'ECIRCUITOPEN' } })
    expect(isRejected(err)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ to: 'open' }))
  })

  it('stays closed however often it is told no', async () => {
    fetchMock.mockImplementation(async () => reply(401))
    for (let i = 0; i < 5; i++) await resilientFetch('svc', 'http://x', undefined, { breaker: TRIP })
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it('gives the last answer when it opens between attempts', async () => {
    fetchMock.mockImplementation(async () => reply(502))
    await resilientFetch('svc', 'http://x', { method: 'POST' }, { breaker: TRIP })
    expect((await resilientFetch('svc', 'http://x', undefined, { ...FAST, retries: 3, breaker: TRIP })).status).toBe(502)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('refuses past the concurrency limit', async () => {
    let finish!: (r: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>(r => { finish = r }))
    const limit = { maxConcurrent: 1, maxQueue: 0 }
    const first = resilientFetch('svc', 'http://x', undefined, limit)
    await expect(resilientFetch('svc', 'http://x', undefined, limit)).rejects.toMatchObject({ code: 'EBULKHEAD' })
    finish(reply(200))
    expect((await first).status).toBe(200)
  })
})

describe('what a send queue can tell apart', () => {
  const retryable = (e: Error & { code?: string }) => /circuit|breaker/i.test(`${e.name} ${e.code ?? ''} ${e.message}`)

  it('names a refusal as the breaker, and a timeout as neither', async () => {
    fetchMock.mockImplementation((_u, init) => hang(init.signal))
    const held = resilientFetch('svc', 'http://x', undefined, { maxConcurrent: 1, maxQueue: 0, timeoutMs: 10, retries: 0 }).catch(e => e)
    const full = await resilientFetch('svc', 'http://x', undefined, { maxConcurrent: 1, maxQueue: 0 }).catch(e => e)
    expect(retryable(full)).toBe(true)
    expect(retryable(await held)).toBe(false)
    fetchMock.mockImplementation(async () => reply(500))
    for (let i = 0; i < 2; i++) await resilientFetch('open', 'http://x', { method: 'POST' }, { breaker: TRIP })
    expect(retryable(await resilientFetch('open', 'http://x', undefined, { breaker: TRIP }).catch(e => e))).toBe(true)
  })
})

describe('kill switch and observers', () => {
  it('is a plain fetch when disabled', async () => {
    vi.stubEnv('RESILIENCE_DISABLED', '1')
    fetchMock.mockImplementation(async () => reply(503))
    await resilientFetch('svc', 'http://x')
    await resilientFetch('svc', 'http://x', { method: 'POST' })
    expect(fetchMock.mock.calls).toEqual([['http://x'], ['http://x', { method: 'POST' }]])
    await expect(execute('svc', async signal => signal)).resolves.toBeUndefined()
  })

  it('logs one line per target and kind a second, and survives a broken observer', async () => {
    const lines: string[] = []
    setResilienceLogger(l => lines.push(l))
    setDependencyRecorder(() => { throw new Error('metrics down') })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockImplementation(async () => reply(503))
    expect((await resilientFetch('svc', 'http://x', undefined, { ...FAST, retries: 3 })).status).toBe(503)
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0])).toMatchObject({ msg: 'dependency_retry', target: 'svc' })
    spy.mockRestore()
  })

  it('writes to the console when no logger is given', async () => {
    setResilienceLogger(undefined)
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(200))
    await resilientFetch('console-svc', 'http://x', undefined, FAST)
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('execute', () => {
  const boom = (status: number) => Object.assign(new Error('boom'), { statusCode: status })

  it('retries only a call marked idempotent', async () => {
    const send = vi.fn().mockRejectedValue(boom(503))
    await expect(execute('sdk', send, FAST)).rejects.toThrow('boom')
    expect(send).toHaveBeenCalledTimes(1)
    await expect(execute('sdk', send, { ...FAST, idempotent: true })).rejects.toThrow('boom')
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('counts server and network errors, not refusals', async () => {
    for (let i = 0; i < 4; i++) await expect(execute('no', async () => { throw boom(400) }, { breaker: TRIP })).rejects.toThrow('boom')
    expect(resilienceSnapshot()).toContainEqual(expect.objectContaining({ target: 'no', state: 'closed' }))
    const down = async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) }
    await expect(execute('down', down, { breaker: TRIP })).rejects.toThrow('refused')
    await expect(execute('down', down, { breaker: TRIP })).rejects.toThrow('refused')
    await expect(execute('down', down, { breaker: TRIP })).rejects.toMatchObject({ code: 'ECIRCUITOPEN' })
  })

  it('times out a hung call and tells it to abort', async () => {
    let seen: AbortSignal | undefined
    await expect(execute('sdk', signal => { seen = signal; return new Promise(() => {}) }, { timeoutMs: 10 })).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(seen?.aborted).toBe(true)
  })

  it('returns the value, or the fallback', async () => {
    await expect(execute('sdk', async () => 7)).resolves.toBe(7)
    await expect(execute('sdk', async () => { throw boom(500) }, { fallback: () => 9 })).resolves.toBe(9)
  })
})
