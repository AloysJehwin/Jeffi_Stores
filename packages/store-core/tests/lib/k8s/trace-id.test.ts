import { describe, it, expect, vi, beforeEach } from 'vitest'

let active: { spanContext: () => { traceId: string } } | undefined
vi.mock('@opentelemetry/api', () => ({ trace: { getActiveSpan: () => active } }))

import { currentTraceId } from '@/lib/shared/otel'

const span = (traceId: string) => ({ spanContext: () => ({ traceId }) })

beforeEach(() => {
  active = undefined
})

describe('trace id', () => {
  it('returns the active trace id, null outside a request or for the invalid id', () => {
    expect(currentTraceId()).toBeNull()
    active = span('4bf92f3577b34da6a3ce929d0e0e4736')
    expect(currentTraceId()).toBe('4bf92f3577b34da6a3ce929d0e0e4736')
    active = span('0'.repeat(32))
    expect(currentTraceId()).toBeNull()
  })
})
