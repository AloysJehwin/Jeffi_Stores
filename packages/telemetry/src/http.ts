// What every incoming request gets (x-request-id, tenant) and what outgoing ones carry. Node announces each
// request on a diagnostics channel, which works however the server was started (Next's included).
import { subscribe } from 'node:diagnostics_channel'
import type { Span } from '@opentelemetry/api'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { currentRequest, enterRequest } from './context'

const VALID_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/

/** The caller's x-request-id, when it is one we are willing to echo and log. */
export function incomingRequestId(value: unknown): string | undefined {
  const id = Array.isArray(value) ? value[0] : value
  return typeof id === 'string' && VALID_ID.test(id) ? id : undefined
}

// Kubelet probes and build assets: they would drown the traces and the request rates.
const NOISE = /^\/(api\/(health|ready)|healthz|readyz|favicon\.ico)(\/?(\?|$))|^\/(_[a-z]+\/)?_next\/static\//
export const isNoise = (url: string | undefined): boolean => NOISE.test(url || '')

/** Our own services (k8s service names and platform hosts), which may be told the request id. */
export function isInternalHost(host: string): boolean {
  return !host.includes('.') || /(\.svc|\.svc\.cluster\.local|(^|\.)jeffistores\.in)$/.test(host)
}

export interface RequestOptions {
  tenantFromHost?: (host: string) => string | null | undefined
}

/** Runs before the server's own handlers. */
export function startRequest(req: IncomingMessage, res: ServerResponse, { tenantFromHost }: RequestOptions = {}): void {
  // Always enter a fresh store, so nothing leaks between requests on one connection.
  if (isNoise(req.url)) return enterRequest({})
  const requestId = incomingRequestId(req.headers['x-request-id'])
  if (requestId) res.setHeader('x-request-id', requestId)
  // Host, not x-tenant-*: those are client-assertable until the middleware strips them.
  const host = req.headers.host
  const tenant = (host && tenantFromHost?.(host)) || undefined
  enterRequest({ requestId, tenant, host, response: res })
}

export function watchRequests(options: RequestOptions = {}): void {
  subscribe('http.server.request.start', message => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse }
    startRequest(request, response, options)
  })
}

/** When the server span starts: the trace id stands in for a request id the caller did not send. */
export function tagServerSpan(span: Span): void {
  const info = currentRequest()
  if (!info) return
  info.span = span
  if (!info.requestId) {
    info.requestId = span.spanContext().traceId
    if (info.response && !info.response.headersSent) info.response.setHeader('x-request-id', info.requestId)
  }
  info.response = undefined
  span.setAttribute('jeffi.request_id', info.requestId)
  if (info.host) span.setAttribute('http.host', info.host)
  if (info.tenant) span.setAttribute('jeffi.tenant', info.tenant)
}

interface OutgoingFetch {
  origin: string
  headers: string | (string | string[])[]
  addHeader(name: string, value: string): void
}

/** Carries the request id to our own services; traceparent is added by the instrumentation itself. */
export function forwardRequestId(_span: Span, request: OutgoingFetch): void {
  const id = currentRequest()?.requestId
  if (!id || String(request.headers).toLowerCase().includes('x-request-id')) return
  try {
    if (isInternalHost(new URL(request.origin).hostname)) request.addHeader('x-request-id', id)
  } catch {}
}
