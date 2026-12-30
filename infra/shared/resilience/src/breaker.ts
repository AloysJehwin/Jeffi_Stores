import type { BreakerState } from './events'

export interface BreakerPolicy {
  /** Rolling window the failure count and ratio are measured over. */
  windowMs: number
  /** The breaker stays closed below this many calls in the window. */
  minRequests: number
  /** Failures needed in the window, and their share of its calls. Both must be reached. */
  failures: number
  ratio: number
  /** How long it stays open before one probe is allowed. */
  openMs: number
}

/** `ok` null: neither (the caller gave up), so it says nothing about the dependency. */
export type Outcome = boolean | null

export interface Ticket {
  generation: number
  probe: boolean
}

const SLICES = 10

export class CircuitBreaker {
  state: BreakerState = 'closed'
  private slices: { at: number; ok: number; failed: number }[] = []
  private openedAt = 0
  private probeAt = 0
  // A result from before the last state change is ignored.
  private generation = 0

  constructor(private readonly onChange: (from: BreakerState, to: BreakerState) => void = () => {}) {}

  private move(to: BreakerState) {
    const from = this.state
    this.state = to
    this.generation++
    this.slices = []
    this.probeAt = 0
    if (to === 'open') this.openedAt = Date.now()
    if (from !== to) this.onChange(from, to)
  }

  /** Milliseconds a caller would have to wait; 0 when a call may go now. Changes nothing. */
  waitMs(p: BreakerPolicy, probeLeaseMs: number): number {
    const now = Date.now()
    if (this.state === 'open') return Math.max(0, this.openedAt + p.openMs - now)
    if (this.state === 'half_open' && this.probeAt) return Math.max(0, this.probeAt + probeLeaseMs - now)
    return 0
  }

  /** A ticket to report the result with, or null when the call must be refused. */
  acquire(p: BreakerPolicy, probeLeaseMs: number): Ticket | null {
    if (this.state === 'closed') return { generation: this.generation, probe: false }
    if (this.waitMs(p, probeLeaseMs) > 0) return null
    if (this.state === 'open') this.move('half_open')
    // One probe at a time; a probe that never reported is replaced once its lease ends.
    this.probeAt = Date.now()
    return { generation: this.generation, probe: true }
  }

  report(ticket: Ticket, ok: Outcome, p: BreakerPolicy): void {
    if (ticket.generation !== this.generation) return
    if (ticket.probe) {
      if (ok === null) this.probeAt = 0
      else this.move(ok ? 'closed' : 'open')
      return
    }
    if (ok === null) return
    const now = Date.now()
    const width = p.windowMs / SLICES
    this.slices = this.slices.filter(s => now - s.at < p.windowMs)
    let slice = this.slices[this.slices.length - 1]
    if (!slice || now - slice.at >= width) this.slices.push((slice = { at: now, ok: 0, failed: 0 }))
    if (ok) slice.ok++
    else slice.failed++
    if (ok) return
    const failed = this.slices.reduce((n, s) => n + s.failed, 0)
    const total = this.slices.reduce((n, s) => n + s.ok + s.failed, 0)
    if (total >= p.minRequests && failed >= p.failures && failed / total >= p.ratio) this.move('open')
  }
}
