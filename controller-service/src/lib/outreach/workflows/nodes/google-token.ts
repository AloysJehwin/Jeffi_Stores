import { createSign } from 'node:crypto'
import { googleHostAllowed } from './connector-hosts'
import { ConnectorRefused } from './connector-send'

// Google access tokens for Sheets, Gmail and Calendar. Pure of the database and the transport: the caller hands in a form
// POST, so a workflow node and an http.request connection share this. Nothing is stored here; callers cache in memory.

export const TOKEN_URI = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/auth/'

/** The narrowest scope each kind of node needs. */
export const SCOPES = {
  sheets: `${API}spreadsheets`,
  gmailSend: `${API}gmail.send`,
  gmailRead: `${API}gmail.readonly`,
  gmailModify: `${API}gmail.modify`,
  calendarEvents: `${API}calendar.events`,
  calendarEventsRead: `${API}calendar.events.readonly`,
  calendarFreebusy: `${API}calendar.freebusy`,
} as const

export const validScopes = (v: string): boolean => v.trim().split(/\s+/).every(s => s.startsWith(API) && /^[A-Za-z0-9._/:-]+$/.test(s))

export interface ServiceAccount {
  client_email: string
  private_key: string
  token_uri: string
}

export type GoogleAuth =
  | { kind: 'service_account'; key: ServiceAccount; actAs?: string }
  | { kind: 'refresh'; clientId: string; clientSecret: string; refreshToken: string }

/** The token endpoint said no (or answered without a token): the status and the raw body, for the caller to scrub. */
export class GoogleTokenError extends Error {
  constructor(public status: number, public body: string) {
    super(`token_http_${status}`)
    this.name = 'GoogleTokenError'
  }
}

const b64url = (b: Buffer | string): string => Buffer.from(b).toString('base64url')

export function parseServiceAccountKey(json: string): ServiceAccount {
  let k: Record<string, unknown>
  try {
    k = JSON.parse(json)
  } catch {
    throw new ConnectorRefused('bad_credentials', 'The credentials are not a service-account key (JSON)')
  }
  const email = typeof k?.client_email === 'string' ? k.client_email : ''
  const key = typeof k?.private_key === 'string' ? k.private_key : ''
  if (!email || !key.includes('PRIVATE KEY')) throw new ConnectorRefused('bad_credentials', 'The key needs client_email and private_key')
  const uri = typeof k.token_uri === 'string' && k.token_uri ? k.token_uri : TOKEN_URI
  if (!googleHostAllowed(uri)) throw new ConnectorRefused('host_not_allowed', 'The key’s token_uri must be on googleapis.com')
  return { client_email: email, private_key: key, token_uri: uri }
}

/** The signed assertion Google exchanges for an access token (RS256, valid for an hour); `sub` acts as a Workspace user. */
export function signJwt(acct: ServiceAccount, nowSec: number, scope: string = SCOPES.sheets, sub?: string): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({ iss: acct.client_email, ...(sub ? { sub } : {}), scope, aud: acct.token_uri, iat: nowSec, exp: nowSec + 3600 }))
  const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(acct.private_key)
  return `${head}.${claims}.${b64url(sig)}`
}

/** The auth a connection of a Google kind describes; `secrets` are its values in slot order. */
export function googleAuthFrom(kind: string, secrets: string[], actAs?: string): GoogleAuth {
  if (kind === 'google_service_account') return { kind: 'service_account', key: parseServiceAccountKey(secrets[0] ?? ''), ...(actAs ? { actAs } : {}) }
  if (kind === 'google_oauth_refresh') {
    const [clientId, clientSecret, refreshToken] = secrets
    if (!clientId || !clientSecret || !refreshToken) throw new ConnectorRefused('bad_credentials', 'A refresh connection needs a client id, a client secret and a refresh token')
    return { kind: 'refresh', clientId, clientSecret, refreshToken }
  }
  throw new ConnectorRefused('connection_not_google', 'That connection is not a Google connection')
}

/** The secret parts an auth holds, for redaction. */
export const authSecrets = (a: GoogleAuth): string[] => (a.kind === 'service_account' ? [a.key.private_key] : [a.clientSecret, a.refreshToken])

export type PostForm = (url: string, form: string) => Promise<{ status: number; body: string }>

/** One access token for `scopes`. A refresh token carries the scopes it was consented for, so `scopes` only apply to a service account. */
export async function mintGoogleToken(auth: GoogleAuth, scopes: string[], now: Date, postForm: PostForm): Promise<{ token: string; ttlS: number }> {
  let url: string
  let form: string
  if (auth.kind === 'service_account') {
    url = auth.key.token_uri
    form = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signJwt(auth.key, Math.floor(now.getTime() / 1000), scopes.join(' '), auth.actAs) }).toString()
  } else {
    url = TOKEN_URI
    form = new URLSearchParams({ grant_type: 'refresh_token', client_id: auth.clientId, client_secret: auth.clientSecret, refresh_token: auth.refreshToken }).toString()
  }
  const res = await postForm(url, form)
  let parsed: { access_token?: unknown; expires_in?: unknown } = {}
  try {
    parsed = JSON.parse(res.body)
  } catch {
    /* not JSON */
  }
  const token = typeof parsed?.access_token === 'string' ? parsed.access_token : ''
  if (res.status < 200 || res.status >= 300 || !token) throw new GoogleTokenError(res.status, res.body)
  const ttl = Number(parsed.expires_in)
  return { token, ttlS: Number.isFinite(ttl) && ttl > 0 ? ttl : 3000 }
}
