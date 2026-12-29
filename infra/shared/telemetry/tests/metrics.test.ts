import { describe, it, expect } from 'vitest'
import { metrics } from '@opentelemetry/api'
import { recordDependencyEvent, recordResilienceEvent } from '../src/metrics'

const added: Record<string, unknown>[] = []
metrics.setGlobalMeterProvider({
  getMeter: () => ({
    createHistogram: () => ({ record: () => {} }),
    createCounter: () => ({ add: (_n: number, attributes: Record<string, unknown>) => void added.push(attributes) }),
  }),
} as never)

describe('dependency events', () => {
  it('counts by target and kind', () => {
    added.length = 0
    recordDependencyEvent({ target: 'razorpay', kind: 'retry' })
    expect(added).toEqual([{ 'dependency.target': 'razorpay', 'event.kind': 'retry' }])
  })

  it('maps resilience events and skips calls and half-open', () => {
    added.length = 0
    for (const e of [
      { kind: 'call', target: 't' },
      { kind: 'retry', target: 't' },
      { kind: 'timeout', target: 't' },
      { kind: 'reject', target: 't' },
      { kind: 'state_change', target: 't', to: 'open' },
      { kind: 'state_change', target: 't', to: 'half_open' },
      { kind: 'state_change', target: 't', to: 'closed' },
    ]) recordResilienceEvent(e)
    expect(added.map(a => a['event.kind'])).toEqual(['retry', 'timeout', 'rejected', 'breaker_open', 'breaker_close'])
  })
})
