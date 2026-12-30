import { AiClientError, AiGatewayError } from './types'
import type { SdkConfig } from './config'

// The gateway holds the HTTP connection open until the queued job completes and
// returns the final JSON, so the SDK stays synchronous (await) while durability
// (queue + retries) lives entirely server-side. The caller never manages jobIds.

/** A non-2xx answer as an error carrying its status and the body's `code`. */
export function gatewayError(status: number, detail: string): AiGatewayError {
  let code: string | undefined
  try {
    const body = JSON.parse(detail) as { code?: unknown }
    if (typeof body?.code === 'string') code = body.code
  } catch { /* not JSON */ }
  return new AiGatewayError(`AI gateway HTTP ${status}: ${detail}`, status, code)
}

/** Bearer auth for /v1 calls; empty when no token is configured. */
export function authHeaders(config: SdkConfig): Record<string, string> {
  return config.token ? { Authorization: `Bearer ${config.token}` } : {}
}

export async function post<T>(config: SdkConfig, path: string, body: unknown): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), config.requestTimeoutMs)
  try {
    const res = await fetch(`${config.gatewayUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(config) },
      signal: ctrl.signal,
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw gatewayError(res.status, detail)
    }
    return (await res.json()) as T
  } catch (err) {
    if (err instanceof AiClientError) throw err
    throw new AiClientError(err instanceof Error ? err.message : 'AI gateway request failed', 'gateway', err)
  } finally {
    clearTimeout(t)
  }
}

export async function get<T>(config: SdkConfig, path: string): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), config.requestTimeoutMs)
  try {
    const res = await fetch(`${config.gatewayUrl}${path}`, { headers: authHeaders(config), signal: ctrl.signal })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw gatewayError(res.status, detail)
    }
    return (await res.json()) as T
  } catch (err) {
    if (err instanceof AiClientError) throw err
    throw new AiClientError(err instanceof Error ? err.message : 'AI gateway request failed', 'gateway', err)
  } finally {
    clearTimeout(t)
  }
}

export async function getHealth(config: SdkConfig): Promise<boolean> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), config.healthTimeoutMs)
  try {
    const res = await fetch(`${config.gatewayUrl}/healthz`, { signal: ctrl.signal })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(t)
  }
}

/** POST and read an NDJSON stream, one parsed object per line. */
export async function* postNdjson<T>(config: SdkConfig, path: string, body: unknown, signal?: AbortSignal): AsyncGenerator<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), config.requestTimeoutMs)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const res = await fetch(`${config.gatewayUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(config) },
      signal: ctrl.signal,
      body: JSON.stringify(body),
    })
    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => '')
      throw gatewayError(res.status, detail)
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (value) buf += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (line) yield JSON.parse(line) as T
      }
      if (done) break
    }
    if (buf.trim()) yield JSON.parse(buf) as T
  } catch (err) {
    if (err instanceof AiClientError) throw err
    throw new AiClientError(err instanceof Error ? err.message : 'AI gateway request failed', 'gateway', err)
  } finally {
    clearTimeout(t)
    signal?.removeEventListener('abort', onAbort)
  }
}
