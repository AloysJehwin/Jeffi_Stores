import { describe, it, expect } from 'vitest'
import { SpanKind, SpanStatusCode } from '@opentelemetry/api'
import { boundedTarget, redactSpan, redMeasurement, requestSampler } from '../src/spans'

const span = (kind: SpanKind, attributes: Record<string, string | number>, code = SpanStatusCode.UNSET) =>
  ({ kind, attributes, duration: [1, 5e8] as [number, number], status: { code } })

describe('redMeasurement', () => {
  it('measures a request by route pattern and counts 5xx as an error', () => {
    const m = redMeasurement(span(SpanKind.SERVER, { 'http.route': '/messages/:id', 'http.method': 'GET', 'http.status_code': 503 }), 'node')
    expect(m).toEqual({
      kind: 'server',
      ms: 1500,
      attributes: { 'http.route': '/messages/:id', 'http.request.method': 'GET', 'http.response.status_code': 503, error: true },
    })
  })

  it('never labels a metric with a raw path', () => {
    const m = redMeasurement(span(SpanKind.SERVER, { 'http.target': '/orders/123' }), 'node')
    expect(m?.attributes['http.route']).toBe('unmatched')
  })

  it('takes only the Next server span in a Next app', () => {
    expect(redMeasurement(span(SpanKind.SERVER, {}), 'next')).toBeNull()
    const own = span(SpanKind.SERVER, { 'next.span_type': 'BaseServer.handleRequest', 'next.route': '/products/[slug]' })
    expect(redMeasurement(own, 'next')?.attributes['http.route']).toBe('/products/[slug]')
  })

  it('measures dependencies by database system or host', () => {
    expect(redMeasurement(span(SpanKind.CLIENT, { 'db.system': 'postgresql' }), 'node')?.attributes).toMatchObject({
      'dependency.type': 'db',
      'dependency.target': 'postgresql',
    })
    expect(redMeasurement(span(SpanKind.CLIENT, { 'url.full': 'https://api.example.test/v1' }), 'node')?.attributes).toMatchObject({
      'dependency.type': 'http',
      'dependency.target': 'api.example.test',
    })
    expect(redMeasurement(span(SpanKind.CLIENT, { 'next.span_type': 'AppRender.fetch' }), 'next')).toBeNull()
    expect(redMeasurement(span(SpanKind.INTERNAL, {}), 'node')).toBeNull()
  })

  it('caps the number of dependency labels', () => {
    for (let i = 0; i < 200; i++) boundedTarget(`host-${i}`)
    expect(boundedTarget('one-more')).toBe('other')
  })
})

describe('requestSampler', () => {
  const dropAll = { shouldSample: () => ({ decision: 0 }), toString: () => 'drop-all' } as never
  const decide = (countDependencies: boolean, kind: SpanKind, attributes: Record<string, string> = {}) =>
    requestSampler(dropAll, countDependencies).shouldSample({} as never, 'id', 'name', kind, attributes, []).decision

  it('records unsampled requests, and dependencies only when they are counted', () => {
    expect(decide(false, SpanKind.SERVER)).toBe(1)
    expect(decide(true, SpanKind.CLIENT)).toBe(1)
    expect(decide(false, SpanKind.CLIENT)).toBe(0)
    expect(decide(true, SpanKind.INTERNAL)).toBe(0)
  })

  it('never records probes', () => {
    expect(decide(true, SpanKind.SERVER, { 'http.target': '/api/ready' })).toBe(0)
    expect(decide(true, SpanKind.SERVER, { 'url.path': '/healthz' })).toBe(0)
  })
})

describe('redactSpan', () => {
  it('cleans names, urls and exception events before export', () => {
    const s = {
      name: 'GET /s/ab12CD34',
      attributes: { 'http.target': '/x?token=abc', 'db.statement': "SELECT 1 WHERE email = 'asha@example.com'" },
      events: [{ attributes: { 'exception.message': 'no user asha@example.com' } }],
    }
    redactSpan(s as never)
    expect(s.name).toBe('GET /s/[redacted]')
    expect(s.attributes['http.target']).toBe('/x?token=[redacted]')
    expect(s.attributes['db.statement']).toBe("SELECT 1 WHERE email = '[email]'")
    expect(s.events[0].attributes['exception.message']).toBe('no user [email]')
  })
})
