import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { drain, isDraining, lifecycle, onClose, onStop, onStopAndWait, shutdownGraceMs, trackWork } from '../src/lifecycle'

beforeEach(() => {
  delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for('jeffi.lifecycle')]
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  delete process.env.SHUTDOWN_GRACE_MS
})

describe('shutdownGraceMs', () => {
  it('is 20s unless SHUTDOWN_GRACE_MS holds a number of 0 or more', () => {
    expect(shutdownGraceMs()).toBe(20_000)
    process.env.SHUTDOWN_GRACE_MS = '5000'
    expect(shutdownGraceMs()).toBe(5000)
    process.env.SHUTDOWN_GRACE_MS = '0'
    expect(shutdownGraceMs()).toBe(0)
    for (const bad of ['-1', 'soon']) {
      process.env.SHUTDOWN_GRACE_MS = bad
      expect(shutdownGraceMs()).toBe(20_000)
    }
  })
})

describe('drain', () => {
  it('stops new work, closes the server, then the clients, each hook once', async () => {
    const order: string[] = []
    onStop(() => { order.push('stop') })
    onClose(() => { order.push('end') })
    expect(isDraining()).toBe(false)
    expect(await drain({ close: () => { order.push('close') }, graceMs: 1000 })).toBe(true)
    expect(isDraining()).toBe(true)
    expect(order).toEqual(['stop', 'close', 'end'])
    await drain({ graceMs: 1000 })
    expect(order).toHaveLength(3)
  })

  it('gives a hanging server the grace period, then closes the clients anyway', async () => {
    const end = vi.fn()
    onClose(end)
    const done = drain({ close: () => new Promise(() => {}), graceMs: 100 })
    await vi.advanceTimersByTimeAsync(100)
    expect(await done).toBe(false)
    expect(end).toHaveBeenCalled()
  })

  it('waits for the jobs a consumer is running before closing the clients', async () => {
    let finish = () => {}
    const job = trackWork((_id: string) => new Promise<void>(resolve => { finish = resolve }))
    void job('j1')
    const end = vi.fn()
    onClose(end)
    const done = drain({ graceMs: 10_000 })
    await vi.advanceTimersByTimeAsync(2000)
    expect(end).not.toHaveBeenCalled()
    finish()
    await vi.advanceTimersByTimeAsync(700)
    expect(await done).toBe(true)
    expect(end).toHaveBeenCalled()
    expect(lifecycle().work).toBe(0)
  })

  it('reports a job still running at the deadline', async () => {
    void trackWork(() => new Promise<void>(() => {}))()
    const done = drain({ graceMs: 300 })
    await vi.advanceTimersByTimeAsync(400)
    expect(await done).toBe(false)
  })

  it('is not held up by a hook that throws or never settles', async () => {
    const end = vi.fn()
    onStop(() => { throw new Error('boom') })
    onStop(() => new Promise(() => {}))
    onClose(end)
    const done = drain({ graceMs: 5000 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await done).toBe(true)
    expect(end).toHaveBeenCalled()
  })

  it('closes the server at once and waits, past the stop hooks’ limit, for what onStopAndWait stops', async () => {
    let finish!: () => void
    const stop = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const close = vi.fn()
    const end = vi.fn()
    onStopAndWait(stop)
    onClose(end)
    const done = drain({ close, graceMs: 20_000 })
    await vi.advanceTimersByTimeAsync(100)
    expect(stop).toHaveBeenCalled()
    expect(close).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)
    expect(end).not.toHaveBeenCalled()
    finish()
    await vi.advanceTimersByTimeAsync(1000)
    expect(await done).toBe(true)
    expect(end).toHaveBeenCalled()
  })
})
