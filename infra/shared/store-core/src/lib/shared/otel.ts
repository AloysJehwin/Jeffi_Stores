import { trace } from '@opentelemetry/api'

// The SDK is set up by @jeffi/telemetry (src/instrumentation.ts). This stays import-light for the middleware.

const NO_TRACE = '0'.repeat(32)

/** Trace id of the current request (also for unsampled requests), or null outside a request. */
export function currentTraceId(): string | null {
  const id = trace.getActiveSpan()?.spanContext().traceId
  return id && id !== NO_TRACE ? id : null
}
