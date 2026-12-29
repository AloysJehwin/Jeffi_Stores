import { createHash } from 'crypto'
import { MarketplaceApiError, cachedToken, marketplaceRequest } from '../http'
import { EBAY_APP_SCOPE, EBAY_HOSTS, EBAY_LIMITS, EBAY_USER_SCOPES, type EbayEnv } from './config'
import { EbayError, ebayErrorRows } from './client'

// Sign-in with the store's own eBay developer app (client id, client secret, RuName). Consent in the
// browser gives a code; the code gives a refresh token (about 18 months, never renewed by eBay) and a
// 2-hour access token. Categories and notification keys use an app token (client credentials).

export interface EbayKeys {
  clientId: string
  clientSecret: string
  ruName: string
}

export const ebayEnvOf = (mode: string | null | undefined): EbayEnv => (mode === 'sandbox' ? 'sandbox' : 'production')

export function ebayKeys(f: Record<string, string>): EbayKeys {
  return { clientId: (f.client_id ?? '').trim(), clientSecret: (f.client_secret ?? '').trim(), ruName: (f.ru_name ?? '').trim() }
}

/** What is missing before Connect can open eBay's consent, in words. */
export function missingKeys(k: EbayKeys): string | null {
  const miss = [!k.clientId && 'App ID (client id)', !k.clientSecret && 'Cert ID (client secret)', !k.ruName && 'RuName'].filter(Boolean)
  return miss.length ? `Fill in ${miss.join(', ')} from your eBay developer account first.` : null
}

export function ebayConsentUrl(env: EbayEnv, k: EbayKeys, state: string): string {
  const url = new URL(`${EBAY_HOSTS[env].auth}/oauth2/authorize`)
  url.searchParams.set('client_id', k.clientId)
  url.searchParams.set('redirect_uri', k.ruName)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', EBAY_USER_SCOPES.join(' '))
  url.searchParams.set('state', state)
  url.searchParams.set('prompt', 'login')
  return url.toString()
}

async function tokenCall(env: EbayEnv, k: EbayKeys, params: Record<string, string>): Promise<Record<string, any>> {
  const basic = Buffer.from(`${k.clientId}:${k.clientSecret}`).toString('base64')
  try {
    const res = await marketplaceRequest({
      url: `${EBAY_HOSTS[env].api}/identity/v1/oauth2/token`,
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
      timeoutMs: 20_000,
      retry: { delays: [1000, 3000] },
    })
    return (await res.json()) as Record<string, any>
  } catch (e) {
    if (!(e instanceof MarketplaceApiError)) throw e
    let reason = ''
    try {
      reason = String(JSON.parse(e.body)?.error ?? '')
    } catch {}
    if (reason === 'invalid_client') throw new EbayError('eBay does not know this App ID and Cert ID. Copy both again from your eBay developer account (the right one: Sandbox or Production).', e.status)
    if (reason === 'invalid_grant') throw new EbayAuthEndedError()
    if (reason === 'invalid_scope') throw new EbayError('Your eBay app is not allowed every permission we ask for. Check the app\'s OAuth scopes at eBay.', e.status)
    const rows = ebayErrorRows(e.body)
    throw new EbayError(rows[0]?.message ? `eBay says: ${rows[0].message}` : 'eBay refused the sign-in. Check the keys and connect again.', e.status)
  }
}

/** The refresh token ended or was withdrawn (changed password, consent taken back). */
export class EbayAuthEndedError extends EbayError {
  constructor() {
    super('The eBay connection has ended (expired, or the consent was withdrawn at eBay). Press Connect in the eBay settings to sign in again.', 401)
    this.name = 'EbayAuthEndedError'
  }
}

export interface EbayGrant {
  refreshToken: string
  /** ISO time the refresh token ends. */
  refreshExpiresAt: string
  accessToken: string
  accessExpiresIn: number
}

/** eBay sends the code URL-encoded in the callback; it is decoded once before use. */
export function decodeEbayCode(code: string): string {
  if (!/%[0-9A-Fa-f]{2}/.test(code)) return code
  try {
    return decodeURIComponent(code)
  } catch {
    return code
  }
}

export async function exchangeEbayCode(env: EbayEnv, k: EbayKeys, code: string, now = Date.now()): Promise<EbayGrant> {
  const res = await tokenCall(env, k, { grant_type: 'authorization_code', code: decodeEbayCode(code), redirect_uri: k.ruName })
  const refreshToken = String(res.refresh_token ?? '')
  const accessToken = String(res.access_token ?? '')
  if (!refreshToken || !accessToken) throw new EbayError('eBay returned no sign-in token. Press Connect again.', 200)
  const life = Number(res.refresh_token_expires_in) > 0 ? Number(res.refresh_token_expires_in) : EBAY_LIMITS.refreshTokenSecs
  return { refreshToken, refreshExpiresAt: new Date(now + life * 1000).toISOString(), accessToken, accessExpiresIn: Number(res.expires_in) || 7200 }
}

const grantKey = (env: EbayEnv, f: Record<string, string>) =>
  `ebay:${env}:${ebayKeys(f).clientId}:${createHash('sha256').update(f.refresh_token ?? '').digest('hex').slice(0, 16)}`

/** The user access token, from the stored refresh token; refreshed near its end or when forced (after a 401). */
export function ebayUserToken(env: EbayEnv, f: Record<string, string>, force = false): Promise<string> {
  if (!f.refresh_token) return Promise.reject(new EbayError('eBay is not connected yet. Press Connect in the eBay settings.', 401))
  if (refreshState(f).expired) return Promise.reject(new EbayAuthEndedError())
  return cachedToken(
    grantKey(env, f),
    async () => {
      const res = await tokenCall(env, ebayKeys(f), { grant_type: 'refresh_token', refresh_token: f.refresh_token, scope: EBAY_USER_SCOPES.join(' ') })
      const token = String(res.access_token ?? '')
      if (!token) throw new EbayError('eBay returned no access token. Try again shortly.', 200)
      return { token, expiresInSecs: Number(res.expires_in) || 7200 }
    },
    force
  )
}

/** The application token (categories, metadata, notification keys). */
export function ebayAppToken(env: EbayEnv, k: EbayKeys, force = false): Promise<string> {
  return cachedToken(
    `ebay-app:${env}:${k.clientId}`,
    async () => {
      const res = await tokenCall(env, k, { grant_type: 'client_credentials', scope: EBAY_APP_SCOPE })
      const token = String(res.access_token ?? '')
      if (!token) throw new EbayError('eBay returned no application token. Check the App ID and Cert ID.', 200)
      return { token, expiresInSecs: Number(res.expires_in) || 7200 }
    },
    force
  )
}

export interface RefreshState {
  expiresAt: string | null
  daysLeft: number | null
  /** Within the reminder window: tell the owner to connect again. */
  remind: boolean
  expired: boolean
}

export function refreshState(f: Record<string, string>, now = Date.now()): RefreshState {
  const at = Date.parse(f.refresh_token_expires_at ?? '')
  if (!f.refresh_token || !Number.isFinite(at)) return { expiresAt: null, daysLeft: null, remind: false, expired: false }
  const daysLeft = Math.floor((at - now) / 86_400_000)
  return { expiresAt: new Date(at).toISOString(), daysLeft, remind: daysLeft <= EBAY_LIMITS.reminderDays, expired: at <= now }
}
