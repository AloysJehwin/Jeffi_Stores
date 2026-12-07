import { createHmac } from 'node:crypto'
import { outreachPool } from '../db'
import { resolveSecrets, secretStatus, SECRET_NAME } from './secrets'
import { googleAuthFrom, mintGoogleToken, GoogleTokenError, validScopes } from './nodes/google-token'

// Connections (WP4.1): a name, an auth kind, the NAMES of the WORKFLOW_SECRET_* values it uses and non-secret settings.
// Values are read from the environment at send time only; nothing here stores, returns or logs one.

export const CONNECTION_KINDS = ['header', 'bearer', 'basic', 'query', 'hmac', 'oauth2_client_credentials', 'google_service_account', 'google_oauth_refresh'] as const
export type ConnectionKind = (typeof CONNECTION_KINDS)[number]

/** The secret slots of each kind, in the order secret_names holds them. */
export const KIND_SLOTS: Record<ConnectionKind, string[]> = {
  header: ['value'],
  bearer: ['token'],
  basic: ['username', 'password'],
  query: ['value'],
  hmac: ['signing secret'],
  oauth2_client_credentials: ['client id', 'client secret'],
  google_service_account: ['service account key (JSON)'],
  google_oauth_refresh: ['client id', 'client secret', 'refresh token'],
}

export interface ConnectionSettings {
  baseUrl?: string
  headerName?: string
  queryName?: string
  tokenUrl?: string
  scope?: string
  hmacAlgorithm?: 'sha256' | 'sha512' | 'sha1'
  hmacHeader?: string
  hmacEncoding?: 'hex' | 'base64'
  hmacPrefix?: string
  /** google_service_account: the Workspace user to act as (domain-wide delegation). */
  actAs?: string
}

export interface Connection {
  id: string
  name: string
  kind: ConnectionKind
  secretNames: string[]
  settings: ConnectionSettings
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

/** What the API returns: the connection and, per secret name, whether it is set. Never a value. */
export interface ConnectionView extends Connection {
  secrets: { name: string; slot: string; set: boolean }[]
}

export interface ConnectionUse {
  id: string
  name: string
  status: string
  draft: boolean
  published: boolean
}

export class ConnectionError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message)
    this.name = 'ConnectionError'
  }
}

const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
const FORBIDDEN_HEADERS = new Set(['host', 'content-length', 'transfer-encoding', 'connection'])
const QUERY_NAME = /^[A-Za-z0-9_.-]{1,64}$/
const UUID = /^[0-9a-f-]{36}$/i
const iso = (v: unknown): string => new Date(v as string).toISOString()

// ---------- validation ----------

function cleanUrl(v: unknown, what: string): string | undefined {
  if (v == null || v === '') return undefined
  if (typeof v !== 'string' || v.length > 500) throw new ConnectionError('bad_settings', `${what} must be an https URL`)
  let u: URL
  try {
    u = new URL(v.trim())
  } catch {
    throw new ConnectionError('bad_settings', `${what} must be an https URL`)
  }
  if (u.protocol !== 'https:') throw new ConnectionError('bad_settings', `${what} must be an https URL`)
  if (u.username || u.password) throw new ConnectionError('bad_settings', `${what} cannot hold credentials`)
  if (u.search || u.hash) throw new ConnectionError('bad_settings', `${what} cannot hold a query or fragment`)
  return u.toString().replace(/\/$/, '')
}

function cleanHeader(v: unknown, what: string, fallback?: string): string | undefined {
  if (v == null || v === '') return fallback
  if (typeof v !== 'string' || !HEADER_NAME.test(v.trim()) || FORBIDDEN_HEADERS.has(v.trim().toLowerCase())) throw new ConnectionError('bad_settings', `${what} is not a valid header name`)
  return v.trim()
}

/** Only the non-secret settings the kind uses, checked; anything else is dropped. */
export function cleanSettings(kind: ConnectionKind, raw: unknown): ConnectionSettings {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: ConnectionSettings = {}
  const baseUrl = cleanUrl(s.baseUrl, 'Base URL')
  if (baseUrl) out.baseUrl = baseUrl
  if (kind === 'header') out.headerName = cleanHeader(s.headerName, 'Header name', 'X-API-Key')
  if (kind === 'query') {
    const q = typeof s.queryName === 'string' && s.queryName.trim() ? s.queryName.trim() : 'api_key'
    if (!QUERY_NAME.test(q)) throw new ConnectionError('bad_settings', 'Query parameter name is not valid')
    out.queryName = q
  }
  if (kind === 'oauth2_client_credentials') {
    const tokenUrl = cleanUrl(s.tokenUrl, 'Token URL')
    if (!tokenUrl) throw new ConnectionError('bad_settings', 'Token URL is required')
    out.tokenUrl = tokenUrl
    if (typeof s.scope === 'string' && s.scope.trim()) {
      if (s.scope.length > 300 || /[\r\n\0]/.test(s.scope)) throw new ConnectionError('bad_settings', 'Scope is not valid')
      out.scope = s.scope.trim()
    }
  }
  if (kind === 'google_service_account' || kind === 'google_oauth_refresh') {
    // Google nodes pick their own scopes; this one is only for an http.request that uses the connection.
    if (typeof s.scope === 'string' && s.scope.trim()) {
      if (s.scope.length > 500 || !validScopes(s.scope)) throw new ConnectionError('bad_settings', 'Scope must be Google API scopes (https://www.googleapis.com/auth/…), separated by spaces')
      out.scope = s.scope.trim().split(/\s+/).join(' ')
    }
    if (kind === 'google_service_account' && typeof s.actAs === 'string' && s.actAs.trim()) {
      if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(s.actAs.trim()) || s.actAs.length > 200) throw new ConnectionError('bad_settings', 'Act as must be an email address')
      out.actAs = s.actAs.trim()
    }
  }
  if (kind === 'hmac') {
    const alg = s.hmacAlgorithm ?? 'sha256'
    if (alg !== 'sha256' && alg !== 'sha512' && alg !== 'sha1') throw new ConnectionError('bad_settings', 'HMAC algorithm must be sha256, sha512 or sha1')
    out.hmacAlgorithm = alg
    out.hmacHeader = cleanHeader(s.hmacHeader, 'Signature header', 'X-Signature')
    const enc = s.hmacEncoding ?? 'hex'
    if (enc !== 'hex' && enc !== 'base64') throw new ConnectionError('bad_settings', 'HMAC encoding must be hex or base64')
    out.hmacEncoding = enc
    const prefix = typeof s.hmacPrefix === 'string' ? s.hmacPrefix : `${alg}=`
    if (prefix.length > 20 || /[\r\n\0]/.test(prefix)) throw new ConnectionError('bad_settings', 'Signature prefix is not valid')
    out.hmacPrefix = prefix
  }
  return out
}

export function cleanName(v: unknown): string {
  const name = typeof v === 'string' ? v.trim() : ''
  if (!name || name.length > 80) throw new ConnectionError('bad_name', 'Give the connection a name of up to 80 characters')
  return name
}

export function cleanSecretNames(kind: ConnectionKind, v: unknown): string[] {
  const slots = KIND_SLOTS[kind]
  if (!Array.isArray(v) || v.length !== slots.length) throw new ConnectionError('bad_secrets', `This kind uses ${slots.length} secret name${slots.length === 1 ? '' : 's'}: ${slots.join(', ')}`)
  return v.map((n, i) => {
    if (typeof n !== 'string' || !SECRET_NAME.test(n)) throw new ConnectionError('bad_secrets', `The ${slots[i]} secret name must be capitals, digits and underscores`)
    return n
  })
}

export function cleanKind(v: unknown): ConnectionKind {
  if (!CONNECTION_KINDS.includes(v as ConnectionKind)) throw new ConnectionError('bad_kind', `Kind must be one of ${CONNECTION_KINDS.join(', ')}`)
  return v as ConnectionKind
}

// ---------- views ----------

const rowToConnection = (r: any): Connection => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  secretNames: r.secret_names ?? [],
  settings: r.settings ?? {},
  createdBy: r.created_by ?? null,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
})

/** Set/missing per secret name, from the process environment. The values are not read into the result. */
export function toView(c: Connection): ConnectionView {
  const slots = KIND_SLOTS[c.kind] ?? []
  return { ...c, secrets: secretStatus(c.secretNames).map((s, i) => ({ ...s, slot: slots[i] ?? 'secret' })) }
}

// ---------- storage ----------

export async function listConnections(): Promise<ConnectionView[]> {
  const r = await outreachPool().query(`SELECT * FROM workflow_connections ORDER BY lower(name)`)
  return r.rows.map(rowToConnection).map(toView)
}

export async function loadConnection(id: string): Promise<Connection | null> {
  if (!UUID.test(id)) return null
  const r = await outreachPool().query(`SELECT * FROM workflow_connections WHERE id = $1`, [id])
  return r.rows[0] ? rowToConnection(r.rows[0]) : null
}

/** Non-archived workflows whose draft or published graph has an http.request node on this connection. */
export async function connectionUses(id: string): Promise<ConnectionUse[]> {
  const r = await outreachPool().query(
    `SELECT w.id, w.name, w.status,
       EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(w.draft_graph->'nodes', '[]'::jsonb)) n WHERE n->>'type' = 'http.request' AND n->'config'->>'connectionId' = $1) AS draft,
       EXISTS (SELECT 1 FROM workflow_versions v, jsonb_array_elements(COALESCE(v.graph->'nodes', '[]'::jsonb)) n WHERE v.id = w.current_version_id AND n->>'type' = 'http.request' AND n->'config'->>'connectionId' = $1) AS published
     FROM workflows w WHERE w.archived_at IS NULL ORDER BY lower(w.name)`,
    [id]
  )
  return r.rows.filter((x: any) => x.draft || x.published).map((x: any) => ({ id: x.id, name: x.name, status: x.status, draft: !!x.draft, published: !!x.published }))
}

export async function getConnectionView(id: string): Promise<(ConnectionView & { usedBy: ConnectionUse[] }) | null> {
  const c = await loadConnection(id)
  if (!c) return null
  return { ...toView(c), usedBy: await connectionUses(id) }
}

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === '23505'

export async function createConnection(input: Record<string, unknown>, actor: { label: string }): Promise<ConnectionView> {
  const kind = cleanKind(input.kind)
  const name = cleanName(input.name)
  const secretNames = cleanSecretNames(kind, input.secretNames)
  const settings = cleanSettings(kind, input.settings)
  try {
    const r = await outreachPool().query(
      `INSERT INTO workflow_connections (name, kind, secret_names, settings, created_by) VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING *`,
      [name, kind, secretNames, JSON.stringify(settings), actor.label]
    )
    return toView(rowToConnection(r.rows[0]))
  } catch (e) {
    if (isUniqueViolation(e)) throw new ConnectionError('name_taken', 'A connection with that name already exists', 409)
    throw e
  }
}

export async function updateConnection(id: string, patch: Record<string, unknown>): Promise<ConnectionView> {
  const cur = await loadConnection(id)
  if (!cur) throw new ConnectionError('not_found', 'Connection not found', 404)
  const kind = patch.kind !== undefined ? cleanKind(patch.kind) : cur.kind
  const name = patch.name !== undefined ? cleanName(patch.name) : cur.name
  const secretNames = cleanSecretNames(kind, patch.secretNames !== undefined ? patch.secretNames : cur.secretNames)
  const settings = cleanSettings(kind, patch.settings !== undefined ? patch.settings : cur.settings)
  try {
    const r = await outreachPool().query(
      `UPDATE workflow_connections SET name = $2, kind = $3, secret_names = $4, settings = $5::jsonb, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, name, kind, secretNames, JSON.stringify(settings)]
    )
    return toView(rowToConnection(r.rows[0]))
  } catch (e) {
    if (isUniqueViolation(e)) throw new ConnectionError('name_taken', 'A connection with that name already exists', 409)
    throw e
  }
}

/** Refused while a published workflow that is active uses it. */
export async function deleteConnection(id: string): Promise<void> {
  const cur = await loadConnection(id)
  if (!cur) throw new ConnectionError('not_found', 'Connection not found', 404)
  const live = (await connectionUses(id)).filter(u => u.published && u.status === 'active')
  if (live.length) throw new ConnectionError('in_use', `Used by active workflows: ${live.map(u => u.name).join(', ')}. Change or pause them first.`, 409)
  await outreachPool().query(`DELETE FROM workflow_connections WHERE id = $1`, [id])
}

// ---------- applying the auth ----------

export interface AuthRequest {
  /** The final URL (query parameters of a `query` connection are added by the caller from the result). */
  url: URL
  method: string
  /** The exact body that will be sent; an HMAC signs it. */
  body: string | null
}

export interface AuthResult {
  headers: Record<string, string>
  query: [string, string][]
  /** Every secret value used (and any token fetched), for redaction. */
  secrets: string[]
}

export interface TokenFetch {
  /** POSTs the form to the token URL (vetted like any other call) and returns the status and body. */
  post(tokenUrl: string, form: string): Promise<{ status: number; body: string }>
  now?: () => number
}

const REFRESH_MARGIN_MS = 60_000
const DEFAULT_TTL_S = 300
const tokens = new Map<string, { token: string; expiresAt: number }>()
const inflight = new Map<string, Promise<string>>()

export const clearTokenCache = () => {
  tokens.clear()
  inflight.clear()
}

/** A cached token until a minute before it expires; one fetch at a time per key. Memory only, never persisted. */
export async function cachedToken(key: string, fetchFresh: () => Promise<{ token: string; ttlS: number }>, now: () => number = Date.now): Promise<string> {
  const hit = tokens.get(key)
  if (hit && hit.expiresAt - REFRESH_MARGIN_MS > now()) return hit.token
  const running = inflight.get(key)
  if (running) return running
  const p = (async () => {
    try {
      const f = await fetchFresh()
      tokens.set(key, { token: f.token, expiresAt: now() + f.ttlS * 1000 })
      return f.token
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, p)
  return p
}

async function oauthToken(conn: Connection, id: string, secret: string, fetcher: TokenFetch): Promise<string> {
  const { tokenUrl, scope } = conn.settings
  if (!tokenUrl) throw new ConnectionError('bad_settings', 'The connection has no token URL')
  // The key changes with the connection's last edit, so a changed token URL or scope is not served from the old token.
  return cachedToken(`${conn.id}:${conn.updatedAt}`, async () => {
    const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, ...(scope ? { scope } : {}) }).toString()
    const res = await fetcher.post(tokenUrl, form)
    // The answer is never echoed: it holds the token, and an error body can hold the client's credentials.
    if (res.status < 200 || res.status >= 300) throw new ConnectionError('oauth_failed', `The token request failed (HTTP ${res.status})`)
    let parsed: any
    try {
      parsed = JSON.parse(res.body)
    } catch {
      throw new ConnectionError('oauth_failed', 'The token answer was not JSON')
    }
    const token = typeof parsed?.access_token === 'string' ? parsed.access_token : ''
    if (!token) throw new ConnectionError('oauth_failed', 'The token answer had no access_token')
    const ttl = Number(parsed.expires_in)
    return { token, ttlS: Number.isFinite(ttl) && ttl > 0 ? ttl : DEFAULT_TTL_S }
  }, fetcher.now)
}

/** The headers and query parameters the connection adds to a request. Throws ConnectionError (missing_secret:NAME, ...). */
export async function applyAuth(conn: Connection, req: AuthRequest, fetcher?: TokenFetch): Promise<AuthResult> {
  const found = resolveSecrets(conn.secretNames)
  const missing = conn.secretNames.find(n => typeof found[n] !== 'string')
  if (missing) throw new ConnectionError(`missing_secret:${missing}`, `The secret ${missing} is not set: add WORKFLOW_SECRET_${missing} to the platform secrets`)
  const [a, b] = conn.secretNames.map(n => found[n])
  const secrets = conn.secretNames.map(n => found[n])
  const headers: Record<string, string> = {}
  const query: [string, string][] = []
  const bad = (v: string) => /[\r\n\0]/.test(v)
  if (secrets.some(bad) && conn.kind !== 'hmac' && conn.kind !== 'google_service_account') throw new ConnectionError('bad_secret_value', 'A secret value holds a character that cannot go in a header')
  switch (conn.kind) {
    case 'header':
      headers[(conn.settings.headerName || 'X-API-Key').toLowerCase()] = a
      break
    case 'bearer':
      headers.authorization = `Bearer ${a}`
      break
    case 'basic':
      headers.authorization = `Basic ${Buffer.from(`${a}:${b}`).toString('base64')}`
      secrets.push(Buffer.from(`${a}:${b}`).toString('base64'))
      break
    case 'query':
      query.push([conn.settings.queryName || 'api_key', a])
      break
    case 'hmac': {
      const alg = conn.settings.hmacAlgorithm || 'sha256'
      const sig = createHmac(alg, a).update(req.body ?? '').digest(conn.settings.hmacEncoding === 'base64' ? 'base64' : 'hex')
      headers[(conn.settings.hmacHeader || 'X-Signature').toLowerCase()] = `${conn.settings.hmacPrefix ?? `${alg}=`}${sig}`
      break
    }
    case 'oauth2_client_credentials': {
      if (!fetcher) throw new ConnectionError('oauth_failed', 'No way to fetch a token')
      const token = await oauthToken(conn, a, b, fetcher)
      headers.authorization = `Bearer ${token}`
      secrets.push(token)
      break
    }
    case 'google_service_account':
    case 'google_oauth_refresh': {
      if (!fetcher) throw new ConnectionError('oauth_failed', 'No way to fetch a token')
      const scopes = (conn.settings.scope ?? '').split(/\s+/).filter(Boolean)
      if (!scopes.length) throw new ConnectionError('bad_settings', 'Set a scope on the connection to use it in an HTTP request')
      const auth = googleAuthFrom(conn.kind, secrets, conn.settings.actAs)
      const token = await cachedToken(`${conn.id}:${conn.updatedAt}:${scopes.join(' ')}`, async () => {
        try {
          return await mintGoogleToken(auth, scopes, new Date((fetcher.now ?? Date.now)()), (u, f) => fetcher.post(u, f))
        } catch (e) {
          // The answer is never echoed: an error body can hold the client's credentials.
          throw new ConnectionError('oauth_failed', e instanceof GoogleTokenError ? `The token request failed (HTTP ${e.status})` : 'The token request failed')
        }
      }, fetcher.now)
      headers.authorization = `Bearer ${token}`
      secrets.push(token)
      break
    }
  }
  return { headers, query, secrets }
}

/** The node's URL against the connection's base URL: a path joins it, and a full URL must stay on the same origin. */
export function resolveUrl(conn: Connection, raw: string): string {
  const base = conn.settings.baseUrl
  if (!base) return raw
  if (raw.startsWith('/')) return `${base}${raw}`
  if (!raw) return base
  let origin: string
  try {
    origin = new URL(raw).origin
  } catch {
    return raw
  }
  if (origin !== new URL(base).origin) throw new ConnectionError('connection_host', 'This connection only sends to its own base URL host')
  return raw
}

/** Blanks every secret value inside strings of a value (answers can echo what was sent). */
export function scrubSecrets<T>(value: T, secrets: readonly string[]): T {
  const list = secrets.filter(s => typeof s === 'string' && s.length >= 4).sort((x, y) => y.length - x.length)
  if (!list.length) return value
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') return list.reduce((s, x) => (s.includes(x) ? s.split(x).join('[redacted]') : s), v)
    if (v === null || typeof v !== 'object' || depth > 12) return v
    if (Array.isArray(v)) return v.map(x => walk(x, depth + 1))
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x, depth + 1)]))
  }
  return walk(value, 0) as T
}
