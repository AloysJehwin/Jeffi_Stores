import { createHash } from 'crypto'
import { clientSecretFor } from '@/lib/integrations/platform-clients'
import { endpointUrl, type ResolvedEndpoints } from './endpoints'
import { MarketplaceApiError, cachedToken, marketplaceJson } from './http'
import { pickNum, pickStr } from './mapping'

// Flipkart sign-in. A third-party app (the platform's partner app, or one the store registered) uses the
// authorization-code flow and keeps a refresh token per store. A self-access app uses client credentials;
// Flipkart's terms forbid sharing those with a third party, so sign-in is the way for hosted stores.

export const FLIPKART_AUTHORIZE_PATH = '/oauth-service/oauth/authorize'
const SCOPE = 'Seller_Api'
// A new refresh token is only issued in the old one's last 21 days, so refresh at least weekly.
const MAX_CACHE_SECS = 7 * 86_400

const env = (k: string) => (process.env[k] ?? '').trim().replace(/^["']+|["']+$/g, '')

/** The app a connection's tokens belong to: stored with a sign-in, else the platform env app; else the self-access app. */
export function flipkartAppKeys(f: Record<string, string>): { id: string; secret: string } {
  if (!f.refresh_token) return { id: f.app_id ?? '', secret: f.app_secret ?? '' }
  const id = f.client_id || env('FLIPKART_APP_ID')
  return { id, secret: clientSecretFor(id, f.client_secret) || env('FLIPKART_APP_SECRET') }
}

export function flipkartAuthorizeUrl(ep: ResolvedEndpoints, input: { clientId: string; redirectUri: string; state: string }): string {
  const url = new URL(`${ep.base}${FLIPKART_AUTHORIZE_PATH}`)
  url.searchParams.set('client_id', input.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', SCOPE)
  url.searchParams.set('state', input.state)
  return url.toString()
}

function tokenCall(ep: ResolvedEndpoints, app: { id: string; secret: string }, params: Record<string, string>) {
  const basic = Buffer.from(`${app.id}:${app.secret}`).toString('base64')
  return marketplaceJson({ url: `${endpointUrl(ep, 'token')}?${new URLSearchParams(params).toString()}`, headers: { Authorization: `Basic ${basic}` }, timeoutMs: 20_000 })
}

/** The refresh token a consent code is worth. */
export async function exchangeFlipkartCode(
  ep: ResolvedEndpoints,
  app: { id: string; secret: string },
  input: { code: string; state: string; redirectUri: string }
): Promise<string> {
  const res = await tokenCall(ep, app, { grant_type: 'authorization_code', code: input.code, redirect_uri: input.redirectUri, state: input.state })
  const token = pickStr(res, ['refresh_token'])
  if (!token) throw new MarketplaceApiError('Flipkart returned no refresh token', 200, '')
  return token
}

async function storeRefreshToken(old: string, next: string): Promise<void> {
  try {
    const { resolveMarketplaceCreds, saveMarketplaceCreds } = await import('@/lib/integrations/resolve')
    const current = await resolveMarketplaceCreds('flipkart')
    if (current?.fields.refresh_token !== old) return
    await saveMarketplaceCreds('flipkart', { ...current, fields: { ...current.fields, refresh_token: next } })
  } catch (e) {
    console.warn('[flipkart] could not store the new refresh token', e instanceof Error ? e.message : e)
  }
}

/** The access token cache key. A shared platform app serves many stores, so it includes the store's own grant. */
export function flipkartTokenKey(ep: ResolvedEndpoints, f: Record<string, string>): string {
  const grant = f.refresh_token ? createHash('sha256').update(f.refresh_token).digest('hex').slice(0, 16) : ''
  return `flipkart:${ep.base}:${flipkartAppKeys(f).id}:${grant}`
}

export function flipkartAccessToken(ep: ResolvedEndpoints, f: Record<string, string>, force: boolean): Promise<string> {
  return cachedToken(
    flipkartTokenKey(ep, f),
    async () => {
      const refresh = f.refresh_token
      const res = await tokenCall(ep, flipkartAppKeys(f), refresh ? { grant_type: 'refresh_token', refresh_token: refresh } : { grant_type: 'client_credentials', scope: SCOPE })
      const token = pickStr(res, ['access_token'])
      if (!token) throw new MarketplaceApiError('Flipkart returned no access token', 200, '')
      const next = pickStr(res, ['refresh_token'])
      if (refresh && next && next !== refresh) await storeRefreshToken(refresh, next)
      const expires = pickNum(res, ['expires_in']) ?? ep.tokenTtlSecs
      return { token, expiresInSecs: refresh ? Math.min(expires, MAX_CACHE_SECS) : expires }
    },
    force
  )
}
