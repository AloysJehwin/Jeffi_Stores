import { describe, it, expect, vi } from 'vitest'
import { currentRequest } from '../src/context'
import { forwardRequestId, incomingRequestId, isInternalHost, isNoise, startRequest, tagServerSpan } from '../src/http'

const TRACE_ID = 'a'.repeat(32)
const serverSpan = () => ({ spanContext: () => ({ traceId: TRACE_ID }), setAttribute: vi.fn() })
const response = () => ({ headersSent: false, setHeader: vi.fn() })
const request = (headers: Record<string, string>, url = '/api/orders') => ({ url, headers })
const outgoing = (origin: string, headers: string[] = []) => ({ origin, headers, addHeader: vi.fn() })

describe('request id', () => {
  it('accepts only a sane incoming id', () => {
    expect(incomingRequestId('req-12345678')).toBe('req-12345678')
    expect(incomingRequestId(['req-12345678', 'x'])).toBe('req-12345678')
    expect(incomingRequestId('short')).toBeUndefined()
    expect(incomingRequestId('bad id\nwith newline')).toBeUndefined()
  })

  it("echoes the caller's id and tags the span with the store", () => {
    const res = response()
    startRequest(request({ 'x-request-id': 'req-12345678', host: 'acme.example' }) as never, res as never, {
      tenantFromHost: () => 'acme',
    })
    const span = serverSpan()
    tagServerSpan(span as never)
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', 'req-12345678')
    expect(res.setHeader).toHaveBeenCalledTimes(1)
    expect(span.setAttribute).toHaveBeenCalledWith('jeffi.tenant', 'acme')
    expect(span.setAttribute).toHaveBeenCalledWith('http.host', 'acme.example')
  })

  it('uses the trace id when the caller sent none', () => {
    const res = response()
    startRequest(request({}) as never, res as never)
    tagServerSpan(serverSpan() as never)
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', TRACE_ID)
    expect(currentRequest()?.requestId).toBe(TRACE_ID)
  })

  it('passes the id to our own services only', () => {
    startRequest(request({ 'x-request-id': 'req-12345678' }) as never, response() as never)
    const internal = outgoing('http://jeffi-stores-messaging-service:3101')
    const external = outgoing('https://api.example.com')
    const already = outgoing('http://documents', ['x-request-id', 'mine'])
    for (const o of [internal, external, already]) forwardRequestId({} as never, o)
    expect(internal.addHeader).toHaveBeenCalledWith('x-request-id', 'req-12345678')
    expect(external.addHeader).not.toHaveBeenCalled()
    expect(already.addHeader).not.toHaveBeenCalled()
  })

  it('starts clean for a probe', () => {
    startRequest(request({ 'x-request-id': 'req-12345678' }) as never, response() as never)
    startRequest(request({}, '/readyz') as never, response() as never)
    expect(currentRequest()).toEqual({})
  })
})

describe('hosts and noise', () => {
  it('knows probes and build assets', () => {
    for (const url of ['/api/health', '/api/ready?x=1', '/healthz', '/readyz', '/_next/static/a.js', '/_admin/_next/static/a.js']) {
      expect(isNoise(url)).toBe(true)
    }
    for (const url of ['/api/healthcheck', '/api/orders', '/']) expect(isNoise(url)).toBe(false)
  })

  it('knows in-cluster and platform hosts', () => {
    expect(isInternalHost('redis')).toBe(true)
    expect(isInternalHost('coroot-coroot.observability.svc.cluster.local')).toBe(true)
    expect(isInternalHost('admin.jeffistores.in')).toBe(true)
    expect(isInternalHost('evil-jeffistores.in')).toBe(false)
    expect(isInternalHost('api.example.com')).toBe(false)
  })
})
