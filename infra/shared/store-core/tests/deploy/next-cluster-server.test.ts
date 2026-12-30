// @vitest-environment node
import { createRequire } from 'node:module'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
// The real shared state: the plain-JS entry and the app code have to agree on its shape.
import { lifecycle, onClose, onStop } from '@jeffi/tenancy/src/lifecycle'

const { installDrain, graceMs } = createRequire(import.meta.url)('../../../../deploy/next-cluster-server.js')

beforeEach(() => {
  delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for('jeffi.lifecycle')]
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

function setup({ listening = true } = {}) {
  const handlers: Record<string, () => void> = {}
  const realExit = vi.fn()
  const proc = { on: (signal: string, fn: () => void) => { handlers[signal] = fn }, exit: realExit as (code?: number) => void }
  const server = { listening, closeIdleConnections: vi.fn(), closeAllConnections: vi.fn() }
  const httpModule = { createServer: () => server }
  installDrain({ proc, httpModule, grace: 1000 })
  httpModule.createServer()
  return { handlers, proc, realExit, server }
}

describe('graceMs', () => {
  it('reads SHUTDOWN_GRACE_MS, 20s without a usable one', () => {
    expect(graceMs({})).toBe(20_000)
    expect(graceMs({ SHUTDOWN_GRACE_MS: '7000' })).toBe(7000)
    expect(graceMs({ SHUTDOWN_GRACE_MS: 'x' })).toBe(20_000)
  })
})

describe('installDrain', () => {
  it("marks the drain installed, so instrumentation's `next start` drain stays out", () => {
    setup()
    expect(lifecycle().handled).toBe(true)
  })

  it('turns readiness off at once, then cuts what is left at the deadline and exits after the pools close', async () => {
    const { handlers, realExit, server } = setup()
    const stop = vi.fn()
    const close = vi.fn()
    onStop(stop)
    onClose(close)

    handlers.SIGTERM()
    expect(lifecycle().draining).toBe(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(stop).toHaveBeenCalled()
    expect(server.closeIdleConnections).toHaveBeenCalledTimes(2)
    expect(server.closeAllConnections).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect(server.closeAllConnections).toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(close).toHaveBeenCalled()
    expect(realExit).toHaveBeenCalledWith(0)
  })

  it("closes the pools once when Next exits by itself, keeping the first exit code", async () => {
    const { handlers, proc, realExit } = setup()
    const close = vi.fn()
    onClose(close)
    handlers.SIGTERM()
    proc.exit(0)
    proc.exit(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(close).toHaveBeenCalledTimes(1)
    expect(realExit).toHaveBeenCalledTimes(1)
    expect(realExit).toHaveBeenCalledWith(0)
  })

  it('exits at once when nothing is listening yet', async () => {
    const { handlers, realExit } = setup({ listening: false })
    handlers.SIGINT()
    await vi.advanceTimersByTimeAsync(0)
    expect(realExit).toHaveBeenCalledWith(0)
  })
})
