// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { drain, redacted, shutdownGraceMs, state } from '../src/lifecycle'

afterEach(() => {
  state.draining = false
  delete process.env.SHUTDOWN_GRACE_MS
  vi.useRealTimers()
})

describe('redacted', () => {
  it('keeps hosts and addresses out of a health body, but not the failure codes', () => {
    const body = {
      ok: false,
      urls: ['http://10.0.0.1:11434'],
      active: 3,
      razer: { reason: 'connect ECONNREFUSED 10.1.2.3:11434', url: 'http://ollama.internal:11434/api' },
      redis: 'getaddrinfo ENOTFOUND jeffi-redis',
      list: ['redis://:pw@host:6379', '[::1]:8080', 5, null],
    }
    expect(redacted(body)).toEqual({
      ok: false,
      razer: { reason: 'connect ECONNREFUSED <host>', url: '<url>' },
      redis: 'getaddrinfo ENOTFOUND <host>',
      list: ['<url>', '<host>', 5, null],
    })
  })
})

describe('shutdownGraceMs', () => {
  it('is 135s unless set, inside the pod grace period of 150s', () => {
    expect(shutdownGraceMs()).toBe(135_000)
    process.env.SHUTDOWN_GRACE_MS = '900'
    expect(shutdownGraceMs()).toBe(900)
  })
})

function parts() {
  const held = { waiting: 0, closed: () => {} }
  const p = {
    server: { close: vi.fn((done: () => void) => { held.closed = done }), closeIdleConnections: vi.fn() },
    stop: vi.fn(),
    waiting: () => held.waiting,
    closeWorker: vi.fn(async () => {}),
    closeClients: vi.fn(async () => {}),
  }
  return { held, p }
}

describe('drain', () => {
  it('keeps the worker taking jobs while a request waits, then closes worker and clients', async () => {
    vi.useFakeTimers()
    const { held, p } = parts()
    held.waiting = 1
    const done = drain(p, 5000)
    expect(state.draining).toBe(true)
    expect(p.stop).toHaveBeenCalled()
    expect(p.server.close).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(600)
    expect(p.server.closeIdleConnections).toHaveBeenCalled()
    expect(p.closeWorker).not.toHaveBeenCalled()
    held.waiting = 0
    await vi.advanceTimersByTimeAsync(100)
    expect(p.closeWorker).toHaveBeenCalled()
    expect(p.closeClients).not.toHaveBeenCalled()
    held.closed()
    await vi.advanceTimersByTimeAsync(0)
    await done
    expect(p.closeClients).toHaveBeenCalled()
  })

  it('closes the clients at the deadline even when the server never does', async () => {
    vi.useFakeTimers()
    const { p } = parts()
    const done = drain(p, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(p.closeClients).toHaveBeenCalled()
  })
})
