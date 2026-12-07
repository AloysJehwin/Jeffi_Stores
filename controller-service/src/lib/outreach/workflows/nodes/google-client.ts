import { cachedToken, loadConnection } from '../connections'
import { resolveSecrets } from '../secrets'
import type { NodeResult } from '../types'
import { googleHostAllowed } from './connector-hosts'
import { ConnectorRefused, excerpt, failed, logSend, post, send, textOf } from './connector-send'
import { authSecrets, googleAuthFrom, GoogleTokenError, mintGoogleToken } from './google-token'
import type { NodeContext, NodeExecutor } from './types'

// The shared client of the Gmail and Calendar nodes and tools: a Google connection (Settings → Connections) gives a token for
// the node's own scopes, and every call goes to googleapis.com only. Tokens are cached in memory per connection and scope set.

/** A Google API answered with an error status. */
export class GoogleApiError extends Error {
  constructor(public status: number, public body: string) {
    super(`http_${status}`)
    this.name = 'GoogleApiError'
  }
}

export interface TokenOptions {
  now: Date
  signal?: AbortSignal
  /** Receives every secret value used, for redaction. */
  secrets: string[]
}

/** An access token for `scopes` from the Google connection `connectionId`. */
export async function googleToken(connectionId: unknown, scopes: readonly string[], o: TokenOptions): Promise<string> {
  const id = typeof connectionId === 'string' ? connectionId.trim() : ''
  if (!id) throw new ConnectorRefused('connection_required', 'Pick a Google connection')
  const conn = await loadConnection(id)
  if (!conn) throw new ConnectorRefused('connection_missing', 'The connection no longer exists')
  if (conn.kind !== 'google_service_account' && conn.kind !== 'google_oauth_refresh') throw new ConnectorRefused('connection_not_google', 'Pick a Google connection')
  const found = resolveSecrets(conn.secretNames)
  const missing = conn.secretNames.find(n => typeof found[n] !== 'string')
  if (missing) throw new ConnectorRefused(`missing_secret:${missing}`, `The secret ${missing} is not set: add WORKFLOW_SECRET_${missing} to the platform secrets`)
  const values = conn.secretNames.map(n => found[n])
  o.secrets.push(...values)
  const auth = googleAuthFrom(conn.kind, values, conn.settings.actAs)
  o.secrets.push(...authSecrets(auth))
  const list = [...scopes].sort()
  const token = await cachedToken(`g:${conn.id}:${conn.updatedAt}:${list.join(' ')}`, () =>
    mintGoogleToken(auth, list, o.now, (u, f) => post(u, f, { 'content-type': 'application/x-www-form-urlencoded' }, o.signal))
  )
  o.secrets.push(token)
  return token
}

export interface CallOptions {
  /** Answer limit in bytes (default 64 KB). */
  maxAnswer?: number
  /** Statuses besides 2xx that are an answer, not an error (e.g. 409 on a repeated event id). */
  allow?: number[]
}

export interface GoogleSession {
  token: string
  secrets: string[]
  host: string
  status: number | null
  call(method: string, url: string, body?: unknown, o?: CallOptions): Promise<any>
}

/** A session for `scopes`; `call` returns the parsed answer or throws GoogleApiError. */
export async function googleSession(connectionId: unknown, scopes: readonly string[], o: TokenOptions): Promise<GoogleSession> {
  const token = await googleToken(connectionId, scopes, o)
  const s: GoogleSession = {
    token,
    secrets: o.secrets,
    host: 'googleapis.com',
    status: null,
    async call(method, url, body, opt = {}) {
      if (!googleHostAllowed(url)) throw new ConnectorRefused('host_not_allowed', 'Only googleapis.com is allowed')
      s.host = new URL(url).host
      const res = await send(method, url, body === undefined ? null : JSON.stringify(body), { authorization: `Bearer ${token}` }, o.signal, opt.maxAnswer)
      s.status = res.status
      const ok = (res.status >= 200 && res.status < 300) || !!opt.allow?.includes(res.status)
      if (!ok) throw new GoogleApiError(res.status, res.body)
      if (!res.body.trim()) return {}
      try {
        return JSON.parse(res.body)
      } catch {
        throw new ConnectorRefused('response_too_large', 'The answer was too large to read')
      }
    },
  }
  return s
}

/** The failed exit's output, scrubbed: the code, and for an HTTP answer its status and a short excerpt. */
export function failureOf(e: unknown, secrets: string[]): { result: NodeResult; error: string } {
  if (e instanceof GoogleTokenError || e instanceof GoogleApiError) {
    const error = `${e instanceof GoogleTokenError ? 'token_http' : 'http'}_${e.status}${e.body ? `: ${excerpt(e.body, secrets)}` : ''}`
    return { result: { kind: 'next', port: 'failed', output: { ok: false, status: e.status, error } }, error }
  }
  const { result, error } = failed(e, secrets)
  return { result: result.kind === 'next' ? { ...result, port: 'failed' } : result, error }
}

/** An executor whose body gets a Google session for `scopes`; any throw takes the failed exit and one log line names the host. */
export function googleNode(label: string, scopes: readonly string[], run: (g: GoogleSession, ctx: NodeContext) => Promise<NodeResult>): NodeExecutor {
  return {
    async execute(ctx) {
      const started = Date.now()
      const secrets: string[] = []
      let session: GoogleSession | null = null
      try {
        session = await googleSession(ctx.config.connectionId, scopes, { now: ctx.now, signal: ctx.signal, secrets })
        const r = await run(session, ctx)
        logSend(label, session.host, session.status, null, started, secrets)
        return r
      } catch (e) {
        const { result, error } = failureOf(e, secrets)
        logSend(label, session?.host ?? 'googleapis.com', e instanceof GoogleApiError || e instanceof GoogleTokenError ? e.status : null, error, started, secrets)
        return result
      }
    },
  }
}

// ---- small parsers shared by the nodes ----

export const str = (v: unknown, max: number): string => textOf(v).slice(0, max)

const ADDRESS = /^[^\s<>@,;"]+@[^\s<>@,;"]+\.[^\s<>@,;"]+$/

/** "a@x.com, Asha <b@y.com>" -> the bare addresses; anything else is refused. Header-safe by construction. */
export function addresses(v: unknown, max = 50): string[] {
  const out: string[] = []
  for (const part of textOf(v).split(/[,;\n]+/)) {
    const t = part.trim()
    if (!t) continue
    const m = /<([^<>]+)>\s*$/.exec(t)
    const addr = (m ? m[1] : t).trim()
    if (!ADDRESS.test(addr) || addr.length > 200) throw new ConnectorRefused('invalid_email', `"${t.slice(0, 60)}" is not an email address`)
    out.push(addr)
  }
  if (out.length > max) throw new ConnectorRefused('too_many_recipients', `At most ${max} addresses`)
  return out
}

/** A list field: an array, a JSON array in text, or comma/newline separated words; only non-empty strings. */
export function listOf(v: unknown, max = 50): string[] {
  let raw: unknown = v
  if (typeof raw === 'string') {
    const t = raw.trim()
    if (t.startsWith('[')) {
      try {
        raw = JSON.parse(t)
      } catch {
        raw = t.split(/[,\n]+/)
      }
    } else raw = t.split(/[,\n]+/)
  }
  return (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean).slice(0, max)
}

export const asBool = (v: unknown): boolean => v === true || v === 'true' || v === 'yes'
