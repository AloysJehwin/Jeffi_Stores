// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ advance: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/engine/cron', () => ({ advanceDueRuns: h.advance }))

import { localTick, localTickEnabled, startLocalTick } from '@controller/lib/outreach/workflows/local-tick'

const ON = { LOCAL_WORKFLOW_WORKER: '1', NODE_ENV: 'development' }
let stop: (() => void) | null = null

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.advance.mockResolvedValue({ claimed: 0, advanced: 0, timedOut: 0, failed: 0 })
})
afterEach(() => {
  stop?.()
  stop = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('localTickEnabled', () => {
  it('is on only for LOCAL_WORKFLOW_WORKER=1 outside production', () => {
    expect(localTickEnabled(ON)).toBe(true)
    expect(localTickEnabled({ NODE_ENV: 'development' })).toBe(false)
    expect(localTickEnabled({ ...ON, LOCAL_WORKFLOW_WORKER: 'true' })).toBe(false)
    expect(localTickEnabled({ ...ON, NODE_ENV: 'production' })).toBe(false)
  })
})

describe('localTick', () => {
  it('advances due test runs only, and stops taking work after its budget', async () => {
    let t = 0
    await localTick(() => t)
    const [, o] = h.advance.mock.calls[0]
    expect(o.testOnly).toBe(true)
    expect(o.stop()).toBe(false)
    t = 40_000
    expect(o.stop()).toBe(true)
  })
})

describe('startLocalTick', () => {
  it('does nothing when off', () => {
    const tick = vi.fn()
    expect(startLocalTick({ env: { NODE_ENV: 'development' }, tick })).toBeNull()
    expect(startLocalTick({ env: { ...ON, NODE_ENV: 'production' }, tick })).toBeNull()
  })

  it('ticks every interval, never two at once, once per process, until stopped', async () => {
    let release = () => {}
    const tick = vi.fn(() => new Promise<{ advanced: number; failed: number }>(res => (release = () => res({ advanced: 1, failed: 0 }))))
    stop = startLocalTick({ env: ON, every: 1_000, tick })
    expect(startLocalTick({ env: ON, every: 1_000, tick })).toBe(stop)
    await vi.advanceTimersByTimeAsync(1_000)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(tick).toHaveBeenCalledTimes(1)
    release()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(tick).toHaveBeenCalledTimes(2)
    stop!()
    stop = null
    release()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(tick).toHaveBeenCalledTimes(2)
  })

  it('a failed tick never stops the next one', async () => {
    const tick = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue({ advanced: 0, failed: 0 })
    stop = startLocalTick({ env: ON, every: 1_000, tick })
    await vi.advanceTimersByTimeAsync(2_000)
    expect(tick).toHaveBeenCalledTimes(2)
  })
})
