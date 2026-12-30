// Span handling: sampling, request tags, RED metrics from request and dependency spans, redaction before export.
import { SpanKind, SpanStatusCode, type Attributes } from '@opentelemetry/api'
import type { ReadableSpan, Sampler, Span, SpanProcessor } from '@opentelemetry/sdk-trace-base'
import { isNoise, tagServerSpan } from './http'
import { instruments } from './metrics'
import { redactString, redactUrl } from './redact'

export type Framework = 'next' | 'node'

// SamplingDecision values, written out so this file doesn't load the SDK.
const NOT_RECORD = 0
const RECORD = 1

/**
 * Probes are never recorded. Server spans always are (they carry the request id), and dependency spans are when
 * RED metrics need to count them; unsampled ones are still not exported.
 */
export function requestSampler(base: Sampler, countDependencies: boolean): Sampler {
  return {
    shouldSample(...args) {
      const [, , , kind, attributes] = args
      const server = kind === SpanKind.SERVER
      if (server && isNoise(String(attributes['http.target'] ?? attributes['url.path'] ?? ''))) return { decision: NOT_RECORD }
      const result = base.shouldSample(...args)
      const wanted = server || (countDependencies && kind === SpanKind.CLIENT)
      return result.decision === NOT_RECORD && wanted ? { ...result, decision: RECORD } : result
    },
    toString: () => `RequestSampler(${base})`,
  }
}

export interface Measurement {
  kind: 'server' | 'dependency'
  ms: number
  attributes: Attributes
}

// Metric labels must stay few: outbound webhooks can call any host.
const MAX_TARGETS = 100
const targets = new Set<string>()
export function boundedTarget(target: string): string {
  if (targets.has(target)) return target
  if (targets.size >= MAX_TARGETS) return 'other'
  targets.add(target)
  return target
}

function hostOf(url: unknown): string | undefined {
  try {
    return typeof url === 'string' ? new URL(url).hostname : undefined
  } catch {
    return undefined
  }
}

type Measurable = Pick<ReadableSpan, 'kind' | 'attributes' | 'duration' | 'status'>

export function redMeasurement(span: Measurable, framework: Framework): Measurement | null {
  const a = span.attributes
  const ms = span.duration[0] * 1000 + span.duration[1] / 1e6
  const status = Number(a['http.response.status_code'] ?? a['http.status_code']) || 0
  const error = span.status.code === SpanStatusCode.ERROR || status >= 500
  if (span.kind === SpanKind.SERVER) {
    // Next has its own server span under the HTTP one; only Next's knows the route.
    if (framework === 'next' && a['next.span_type'] !== 'BaseServer.handleRequest') return null
    return {
      kind: 'server',
      ms,
      attributes: {
        // The route pattern only: a raw path would make a series per id.
        'http.route': String(a['next.route'] ?? a['http.route'] ?? 'unmatched'),
        'http.request.method': String(a['http.request.method'] ?? a['http.method'] ?? 'GET'),
        ...(status ? { 'http.response.status_code': status } : {}),
        error,
      },
    }
  }
  if (span.kind !== SpanKind.CLIENT) return null
  // Next's own fetch span duplicates the undici one.
  if (a['next.span_type']) return null
  const db = a['db.system.name'] ?? a['db.system']
  const target = db ?? a['server.address'] ?? a['net.peer.name'] ?? hostOf(a['url.full'] ?? a['http.url'])
  if (!target) return null
  return {
    kind: 'dependency',
    ms,
    attributes: { 'dependency.type': db ? 'db' : 'http', 'dependency.target': boundedTarget(String(target)), error },
  }
}

const idle = { onStart() {}, shutdown: async () => {}, forceFlush: async () => {} }

export const correlationProcessor: SpanProcessor = {
  ...idle,
  onStart(span: Span) {
    if (span.kind === SpanKind.SERVER) tagServerSpan(span)
  },
  onEnd() {},
}

export function redProcessor(framework: Framework): SpanProcessor {
  return {
    ...idle,
    onEnd(span: ReadableSpan) {
      const m = redMeasurement(span, framework)
      if (!m) return
      const tenant = span.resource.attributes['jeffi.tenant']
      instruments()[m.kind].record(m.ms, tenant ? { ...m.attributes, 'jeffi.tenant': tenant } : m.attributes)
    },
  }
}

const URL_ATTRIBUTES = ['url.full', 'url.path', 'url.query', 'http.url', 'http.target']
const TEXT_ATTRIBUTES = ['db.statement', 'db.query.text', 'exception.message', 'exception.stacktrace']

function redactAttributes(attributes: Attributes | undefined): void {
  if (!attributes) return
  for (const k of URL_ATTRIBUTES) if (typeof attributes[k] === 'string') attributes[k] = redactUrl(attributes[k] as string)
  for (const k of TEXT_ATTRIBUTES) if (typeof attributes[k] === 'string') attributes[k] = redactString(attributes[k] as string)
}

/** Edits the ended span in place, before the batch exporter reads it. */
export function redactSpan(span: ReadableSpan): void {
  redactAttributes(span.attributes)
  for (const event of span.events) redactAttributes(event.attributes)
  ;(span as { name: string }).name = redactUrl(span.name)
}

export const redactionProcessor: SpanProcessor = {
  ...idle,
  onEnd(span: ReadableSpan) {
    if (span.spanContext().traceFlags & 1) redactSpan(span)
  },
}
