// The current request's ids, for log lines and span tags. Without a started SDK everything here is empty.
import { AsyncLocalStorage } from 'node:async_hooks'
import { isSpanContextValid, trace, type Span } from '@opentelemetry/api'

export interface RequestInfo {
  requestId?: string
  tenant?: string
  host?: string
  /** The server span, once it has started. */
  span?: Span
  /** Held only until x-request-id is set. */
  response?: { headersSent: boolean; setHeader(name: string, value: string): unknown }
}

// On globalThis because Next compiles instrumentation and routes into separate bundles.
const KEY = Symbol.for('jeffi.telemetry.requests')
const globals = globalThis as { [KEY]?: AsyncLocalStorage<RequestInfo> }
const requests = (globals[KEY] ??= new AsyncLocalStorage<RequestInfo>())

export const enterRequest = (info: RequestInfo): void => requests.enterWith(info)

export const currentRequest = (): RequestInfo | undefined => requests.getStore()

export function currentTrace(): { trace_id: string; span_id: string } | null {
  const ctx = trace.getActiveSpan()?.spanContext()
  return ctx && isSpanContextValid(ctx) ? { trace_id: ctx.traceId, span_id: ctx.spanId } : null
}

/** Tags the current request's trace and log lines with the store it belongs to. */
export function setTenant(slug: string): void {
  const info = currentRequest()
  if (info) info.tenant = slug
  info?.span?.setAttribute('jeffi.tenant', slug)
  const active = trace.getActiveSpan()
  if (active && active !== info?.span) active.setAttribute('jeffi.tenant', slug)
}
