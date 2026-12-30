// RED instruments and the dependency-event API. They go through the global OTel meter, which is a no-op until
// the SDK has started with a metrics endpoint, so callers never need to check.
import { metrics, trace, type Counter, type Histogram, type MeterProvider } from '@opentelemetry/api'
import { log } from './logger'

export type DependencyEventKind = 'retry' | 'timeout' | 'breaker_open' | 'breaker_close' | 'rejected'

const BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000]

interface Instruments {
  provider: MeterProvider
  server: Histogram
  dependency: Histogram
  events: Counter
}
let cached: Instruments | undefined

export function instruments(): Instruments {
  const provider = metrics.getMeterProvider()
  if (cached?.provider !== provider) {
    const meter = provider.getMeter('@jeffi/telemetry')
    const duration = (name: string) => meter.createHistogram(name, { unit: 'ms', advice: { explicitBucketBoundaries: BUCKETS_MS } })
    cached = {
      provider,
      server: duration('jeffi.server.duration'),
      dependency: duration('jeffi.dependency.duration'),
      events: meter.createCounter('jeffi.dependency.events'),
    }
  }
  return cached
}

function countEvent(target: string, kind: DependencyEventKind): void {
  instruments().events.add(1, { 'dependency.target': target, 'event.kind': kind })
  trace.getActiveSpan()?.addEvent(`dependency.${kind}`, { 'dependency.target': target })
}

/**
 * Called by retry, timeout and circuit-breaker code. `target` is a short stable name for the dependency
 * ('messaging', 'razorpay', 'postgres'), never a URL or an id: it becomes a metric label.
 */
export function recordDependencyEvent({ target, kind }: { target: string; kind: DependencyEventKind }): void {
  countEvent(target, kind)
  // Only state changes are logged; retries and rejections are per request.
  if (kind === 'breaker_open') log.warn('circuit breaker opened', { dependency: target })
  if (kind === 'breaker_close') log.info('circuit breaker closed', { dependency: target })
}

/**
 * For @jeffi/resilience: setDependencyRecorder(recordResilienceEvent). It logs these itself, so they are only
 * counted; its 'call' events are skipped, as outbound calls are already measured from their spans.
 */
export function recordResilienceEvent({ kind, target, to }: { kind: string; target: string; to?: string }): void {
  if (kind === 'retry' || kind === 'timeout') countEvent(target, kind)
  else if (kind === 'reject') countEvent(target, 'rejected')
  else if (kind === 'state_change' && to === 'open') countEvent(target, 'breaker_open')
  else if (kind === 'state_change' && to === 'closed') countEvent(target, 'breaker_close')
}
