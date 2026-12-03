import { currentRunLog } from './run-log'
import { redact, redactHeaders, redactString, redactUrl, type RedactOptions } from './redact'

const MARK = Symbol.for('workflow.httpCapture')
const MAX_BODY = 16 * 1024
const MAX_READ = 256 * 1024
const READ_WAIT_MS = 1500

const clip = (s: string): string => (s.length > MAX_BODY ? `${s.slice(0, MAX_BODY)}…[truncated ${s.length - MAX_BODY} chars]` : s)

/** A body as redacted JSON when it parses, else a redacted, clipped string. */
function shape(text: string, o: RedactOptions): unknown {
  if (text.length <= MAX_BODY) {
    try {
      return redact(JSON.parse(text), o)
    } catch {
      /* not JSON */
    }
  }
  return clip(redactString(text, o))
}

const hostPath = (url: string): string => {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname}`
  } catch {
    return url.slice(0, 80)
  }
}

export function installHttpCapture(): void {
  const g = globalThis as any
  if (g[MARK]) return
  const original: typeof fetch = g.fetch
  if (typeof original !== 'function') return
  g[MARK] = true

  g.fetch = async function capturedFetch(input: any, init?: any): Promise<Response> {
    const log = currentRunLog()
    if (!log) return original(input, init)

    let method = 'GET'
    let url = ''
    let reqHeaders: Record<string, string> = {}
    let reqBody: unknown
    const seq = log.seq
    const nodeId = log.nodeId
    const o: RedactOptions = { secrets: log.secretValues, maskPhones: true }
    try {
      const isReq = typeof input === 'object' && input !== null && typeof input.url === 'string'
      method = String(init?.method ?? (isReq ? input.method : null) ?? 'GET').toUpperCase()
      url = redactUrl(isReq ? input.url : String(input instanceof URL ? input.href : input), o)
      reqHeaders = redactHeaders(init?.headers ?? (isReq ? input.headers : undefined), o)
      if (typeof init?.body === 'string') reqBody = shape(init.body, o)
    } catch {
      /* capture is best effort */
    }

    const started = Date.now()
    let res: Response
    try {
      res = await original(input, init)
    } catch (e) {
      try {
        log.add({ level: 'error', kind: 'http', message: `${method} ${hostPath(url)} failed`, data: { url, method, error: redactString((e as Error)?.message ?? String(e), o) }, durationMs: Date.now() - started, nodeId, seq })
      } catch {
        /* never into the caller */
      }
      throw e
    }
    const latency = Date.now() - started

    try {
      const status = res.status
      const type = res.headers.get('content-type') ?? ''
      const len = Number(res.headers.get('content-length'))
      const readable = /json|text/i.test(type) && !/event-stream/i.test(type) && !(Number.isFinite(len) && len > MAX_READ)
      const respHeaders = redactHeaders(res.headers, o)
      const line = (body: unknown) =>
        log.add({
          level: status >= 400 ? 'warn' : 'info',
          kind: 'http',
          message: `${method} ${hostPath(url)} → ${status}`,
          durationMs: latency,
          data: { method, url, status, request: { headers: reqHeaders, body: reqBody }, response: { headers: respHeaders, body } },
          nodeId,
          seq,
        })
      if (!readable) line(undefined)
      else {
        const clone = res.clone()
        log.track(
          Promise.race([clone.text().then(t => shape(t, o), () => undefined), new Promise<undefined>(r => setTimeout(() => r(undefined), READ_WAIT_MS).unref?.())]).then(
            body => line(body),
            () => line(undefined)
          )
        )
      }
    } catch {
      /* never into the caller */
    }
    return res
  }
}
