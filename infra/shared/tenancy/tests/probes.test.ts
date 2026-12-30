import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { lifecycle } from '../src/lifecycle'
import { failureCode, pingPool, pingRedis, probe, readiness, resetProbes } from '../src/probes'

beforeEach(() => {
  resetProbes()
  lifecycle().draining = false
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  lifecycle().draining = false
  vi.useRealTimers()
  delete process.env.READY_REQUIRE_REDIS
  delete process.env.READY_CACHE_MS
})

const failing = (code?: string, message = 'down') => async () => { throw Object.assign(new Error(message), code ? { code } : {}) }

describe('failureCode', () => {
  it('passes a code on and nothing else', () => {
    expect(failureCode({ code: 'ECONNREFUSED' })).toBe('ECONNREFUSED')
    expect(failureCode({ code: '28P01' })).toBe('28P01')
    expect(failureCode(new Error('password for user x'))).toBe('error')
    expect(failureCode({ code: 'db.internal:5432' })).toBe('error')
    expect(failureCode(undefined)).toBe('error')
  })
})

describe('probe', () => {
  it('holds a result for 2s', async () => {
    const run = vi.fn(async () => 'busy')
    const check = probe('db', run)
    expect(await check()).toEqual({ ok: true, detail: 'busy' })
    await check()
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2001)
    await check()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('asks every time with READY_CACHE_MS=0', async () => {
    process.env.READY_CACHE_MS = '0'
    const run = vi.fn(async () => 1)
    const check = probe('db', run)
    expect(await check()).toEqual({ ok: true, detail: 'ok' })
    await check()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('times out after 1s, keeps one call in flight and replaces a stuck one', async () => {
    const run = vi.fn(() => new Promise(() => {}))
    const check = probe('db', run)
    const ask = async () => {
      const result = check()
      await vi.advanceTimersByTimeAsync(1000)
      return result
    }
    expect(await ask()).toEqual({ ok: false, detail: 'timeout' })
    await vi.advanceTimersByTimeAsync(2001)
    await ask()
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    await ask()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('logs a failure once per kind, without the connection string', async () => {
    process.env.READY_CACHE_MS = '0'
    const check = probe('db', failing('ECONNREFUSED', 'connect postgres://u:secret@host:5432/x failed'))
    await check()
    await check()
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledWith('[ready] db: connect <url> failed')
  })
})

describe('readiness', () => {
  it('is 200 when every check answers', async () => {
    expect(await readiness({ db: probe('db', async () => 'ok') })).toEqual({ status: 200, body: { status: 'ready', checks: { db: 'ok' } } })
  })

  it('is 503 naming the failing check', async () => {
    const r = await readiness({ db: probe('db', failing('57P03')), storeDb: probe('storeDb', async () => 'ok') })
    expect(r).toEqual({ status: 503, body: { status: 'not_ready', checks: { db: 'fail: 57P03', storeDb: 'ok' } } })
  })

  it('only reports a redis failure, unless READY_REQUIRE_REDIS=1', async () => {
    const redis = probe('redis', failing())
    expect(await readiness({ redis })).toMatchObject({ status: 200, body: { checks: { redis: 'degraded: error' } } })
    process.env.READY_REQUIRE_REDIS = '1'
    expect(await readiness({ redis })).toMatchObject({ status: 503, body: { checks: { redis: 'fail: error' } } })
  })

  it('is 503 while draining and touches nothing', async () => {
    const run = vi.fn()
    lifecycle().draining = true
    expect(await readiness({ db: probe('db', run) })).toEqual({ status: 503, body: { status: 'draining', checks: {} } })
    expect(run).not.toHaveBeenCalled()
  })
})

describe('pingPool', () => {
  it('runs SELECT 1, and counts a fully used pool as answering', async () => {
    const query = vi.fn(async () => ({}))
    expect(await pingPool({ query, totalCount: 2, idleCount: 1 })).toBe('ok')
    expect(query).toHaveBeenCalledWith('SELECT 1')
    query.mockClear()
    expect(await pingPool({ query, totalCount: 2, idleCount: 0 })).toBe('busy')
    expect(query).not.toHaveBeenCalled()
  })
})

describe('pingRedis', () => {
  it('reads the reply, and accepts the in-memory stand-in', async () => {
    expect(await pingRedis({})).toBe('ok (no ping; in-memory)')
    expect(await pingRedis({ ping: async () => 'PONG' })).toBe('ok')
    expect(await pingRedis({ ping: async () => true })).toBe('ok')
    expect(await pingRedis({ ping: async () => 'NOPE' })).toBe('unexpected: NOPE')
  })
})
