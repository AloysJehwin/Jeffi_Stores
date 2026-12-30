import crypto from 'crypto'
import { platformOAuthBaseUrl } from '@/lib/catalog/brand'
import { signAdminState, verifyAdminState, type AdminOAuthState } from '@/lib/shared/oauth-state'

// Team hub's per-member Google sign-in: Calendar events (with Meet) and Gmail send. Sensitive scopes, not restricted.

export const TEAM_GOOGLE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
] as const

export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events'
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send'

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'

export class GoogleApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string
  ) {
    super(message || code)
  }
}

export function googleClient(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_TEAM_OAUTH_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID
  const clientSecret = process.env.GOOGLE_TEAM_OAUTH_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET
  return clientId && clientSecret ? { clientId, clientSecret } : null
}

/** Registered with Google; the callback lands on the platform OAuth host, then returns to the store's admin. */
export const teamRedirectUri = (path = '/api/admin/team-hub/google/callback', base: string = platformOAuthBaseUrl()) => `${base}${path}`

export const googleConfigured = () => !!googleClient()

export type TeamGoogleProvider = 'team_hub_google' | 'ctl_team_hub_google'

export interface TeamGoogleState extends AdminOAuthState {
  provider: TeamGoogleProvider
  adminId: string
}

// `provider` keeps a store's state from finishing the controller's flow and the other way round (the controller's tenantId is 'controller').
export function signTeamState(adminId: string, tenantId: string, returnBase?: string, provider: TeamGoogleProvider = 'team_hub_google'): string {
  const s: TeamGoogleState = { tenantId, provider, nonce: crypto.randomBytes(8).toString('hex'), adminId, returnBase }
  return signAdminState(s)
}

export function verifyTeamState(state: string | null | undefined, provider: TeamGoogleProvider = 'team_hub_google'): TeamGoogleState | null {
  const s = state ? verifyAdminState(state) : null
  return s && s.provider === provider && s.adminId ? (s as TeamGoogleState) : null
}

export function authorizeUrl(opts: { redirectUri: string; state: string; loginHint?: string | null }): string {
  const c = googleClient()
  if (!c) throw new GoogleApiError(503, 'not_configured', 'Google sign-in is not configured')
  const u = new URL(AUTH_URL)
  u.searchParams.set('client_id', c.clientId)
  u.searchParams.set('redirect_uri', opts.redirectUri)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('scope', TEAM_GOOGLE_SCOPES.join(' '))
  u.searchParams.set('access_type', 'offline')
  // No include_granted_scopes: it merges the account's earlier grants to this client (YouTube, drive.file)
  // into the request, and Google refuses those together (invalid_request).
  u.searchParams.set('prompt', 'consent')
  u.searchParams.set('state', opts.state)
  if (opts.loginHint) u.searchParams.set('login_hint', opts.loginHint)
  return u.toString()
}

async function tokenCall(body: Record<string, string>): Promise<any> {
  const c = googleClient()
  if (!c) throw new GoogleApiError(503, 'not_configured', 'Google sign-in is not configured')
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...body }),
    signal: AbortSignal.timeout(10_000),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new GoogleApiError(res.status, String(data?.error || 'token_failed'), data?.error_description)
  return data
}

export interface CodeExchange {
  refreshToken: string
  accessToken: string
  scopes: string[]
  email: string | null
}

export async function exchangeCode(code: string, redirectUri: string): Promise<CodeExchange> {
  const d = await tokenCall({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' })
  if (!d.refresh_token) throw new GoogleApiError(400, 'no_refresh_token', 'Google did not return offline access')
  return {
    refreshToken: String(d.refresh_token),
    accessToken: String(d.access_token || ''),
    scopes: typeof d.scope === 'string' ? d.scope.split(/\s+/).filter(Boolean) : [],
    email: emailFromIdToken(d.id_token),
  }
}

/** The email claim of an id_token Google just handed us over TLS; not used for trust beyond display. */
export function emailFromIdToken(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null
  try {
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8'))
    return typeof claims.email === 'string' ? claims.email : null
  } catch {
    return null
  }
}

export async function refreshAccessToken(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }> {
  const d = await tokenCall({ refresh_token: refreshToken, grant_type: 'refresh_token' })
  return { accessToken: String(d.access_token), expiresIn: Number(d.expires_in) || 3600 }
}

export async function revokeToken(token: string): Promise<boolean> {
  try {
    const res = await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    })
    return res.ok
  } catch {
    return false
  }
}

/** Authorized JSON call; `allow` lists non-2xx statuses returned as null instead of thrown. */
export async function googleJson<T = any>(accessToken: string, method: string, url: string, body?: unknown, allow: number[] = []): Promise<T | null> {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  })
  if (allow.includes(res.status)) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new GoogleApiError(res.status, String(data?.error?.status || data?.error?.message || 'google_error'), data?.error?.message)
  return data as T
}
