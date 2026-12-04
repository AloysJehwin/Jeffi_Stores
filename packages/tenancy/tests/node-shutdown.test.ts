import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { shutdownOnSignals, type DrainableServer } from '../src/node-shutdown'

beforeEach(() => {
  delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for('jeffi.lifecycle')]
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

// Registers on a stand-in for process.on, so no real signal handler stays on the test runner.
function install(app: DrainableServer) {
  const handlers: Record<string, (signal: string) => void> = {}
  const on = vi.spyOn(process, 'on').mockImplementation(((signal: string, fn: (s: string) => void) => {
    handlers[signal] = fn
    return process
  }) as never)
  shutdownOnSignals(app)
  on.mockRestore()
  return handlers
}

describe('shutdownOnSignals', () => {
  it('drains once, sweeping idle sockets while the server closes, then exits 0', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    let closed = () => {}
    const app = {
      close: vi.fn(() => new Promise<void>(resolve => { closed = resolve })),
      server: { closeIdleConnections: vi.fn() },
      log: { info: vi.fn() },
    }
    const handlers = install(app)
    handlers.SIGTERM('SIGTERM')
    handlers.SIGINT('SIGINT')
    await vi.advanceTimersByTimeAsync(600)
    expect(app.close).toHaveBeenCalledTimes(1)
    expect(app.server.closeIdleConnections).toHaveBeenCalledTimes(2)
    expect(exit).not.toHaveBeenCalled()
    closed()
    await vi.advanceTimersByTimeAsync(0)
    expect(exit).toHaveBeenCalledWith(0)
    expect(app.log.info).toHaveBeenCalledWith('SIGTERM: draining')
    expect(app.log.info).toHaveBeenCalledWith('drained')
  })
})
