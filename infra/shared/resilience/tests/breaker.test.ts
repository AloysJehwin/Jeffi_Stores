import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { CircuitBreaker, type BreakerPolicy } from '../src/breaker'

const P: BreakerPolicy = { windowMs: 10_000, minRequests: 4, failures: 2, ratio: 0.5, openMs: 1_000 }
const LEASE = 5_000

function record(b: CircuitBreaker, ok: boolean | null) {
  const t = b.acquire(P, LEASE)
  if (!t) throw new Error('refused')
  b.report(t, ok, P)
}

function opened(onChange?: (from: string, to: string) => void) {
  const b = new CircuitBreaker(onChange)
  for (let i = 0; i < P.minRequests; i++) record(b, false)
  return b
}

describe('CircuitBreaker', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('stays closed below the minimum number of calls', () => {
    const b = new CircuitBreaker()
    record(b, false)
    record(b, false)
    record(b, false)
    expect(b.state).toBe('closed')
    record(b, false)
    expect(b.state).toBe('open')
  })

  it('needs the failure ratio as well as the count', () => {
    const b = new CircuitBreaker()
    for (let i = 0; i < 6; i++) record(b, true)
    for (let i = 0; i < 5; i++) record(b, false)
    expect(b.state).toBe('closed')
    record(b, false)
    expect(b.state).toBe('open')
  })

  it('forgets failures older than the window', () => {
    const b = new CircuitBreaker()
    record(b, false)
    record(b, false)
    record(b, false)
    vi.advanceTimersByTime(P.windowMs + 1)
    record(b, false)
    expect(b.state).toBe('closed')
  })

  it('refuses while open, then lets one probe through and closes on success', () => {
    const seen: string[] = []
    const b = opened((from, to) => seen.push(`${from}>${to}`))
    expect(b.acquire(P, LEASE)).toBeNull()
    expect(b.waitMs(P, LEASE)).toBe(P.openMs)
    vi.advanceTimersByTime(P.openMs)
    const probe = b.acquire(P, LEASE)!
    expect(probe.probe).toBe(true)
    expect(b.acquire(P, LEASE)).toBeNull()
    b.report(probe, true, P)
    expect(b.state).toBe('closed')
    expect(seen).toEqual(['closed>open', 'open>half_open', 'half_open>closed'])
  })

  it('opens again when the probe fails', () => {
    const b = opened()
    vi.advanceTimersByTime(P.openMs)
    b.report(b.acquire(P, LEASE)!, false, P)
    expect(b.state).toBe('open')
    expect(b.acquire(P, LEASE)).toBeNull()
  })

  it('replaces a probe that was given up on or never reported', () => {
    const b = opened()
    vi.advanceTimersByTime(P.openMs)
    b.report(b.acquire(P, LEASE)!, null, P)
    expect(b.acquire(P, LEASE)).not.toBeNull()
    expect(b.acquire(P, LEASE)).toBeNull()
    vi.advanceTimersByTime(LEASE)
    expect(b.acquire(P, LEASE)).not.toBeNull()
  })

  it('ignores results from before a state change, and cancelled calls', () => {
    const b = new CircuitBreaker()
    const late = b.acquire(P, LEASE)!
    for (let i = 0; i < 10; i++) record(b, null)
    expect(b.state).toBe('closed')
    for (let i = 0; i < P.minRequests; i++) record(b, false)
    b.report(late, true, P)
    expect(b.state).toBe('open')
  })
})
