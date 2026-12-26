import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import { ebayConsentUrl, ebayEnvOf, ebayKeys, exchangeEbayCode, missingKeys } from './auth'
import { EbayError } from './client'
import { challengeResponse, isVerificationToken, newVerificationToken } from './notifications'

// What the settings page and the two eBay addresses (consent callback, deletion notices) need, apart from the routes.

export const EBAY_WEBHOOK_PATH = '/api/webhooks/marketplaces/ebay'
export const EBAY_CALLBACK_PATH = '/api/admin/marketplaces/ebay/oauth/callback'

type Creds = Pick<MarketplaceCreds, 'mode' | 'fields'> & Partial<MarketplaceCreds>

/** The address the owner types into eBay's notification settings, and that the challenge is worked out with. */
export const deletionAddress = (origin: string) => `${origin.replace(/\/+$/, '')}${EBAY_WEBHOOK_PATH}`

/** Saved settings get their own verification token once; a token the owner already gave eBay is kept. */
export function withVerificationToken<T extends Creds>(creds: T): T {
  if (isVerificationToken(creds.fields.verification_token)) return creds
  return { ...creds, fields: { ...creds.fields, verification_token: newVerificationToken() } }
}

/** eBay's GET to the deletion address: SHA-256 of its code, the store's token and the address itself. */
export function answerChallenge(creds: Creds | null, url: URL): { status: number; body: Record<string, string> } {
  const code = url.searchParams.get('challenge_code')
  const token = creds?.fields.verification_token
  if (!code || !isVerificationToken(token)) return { status: 404, body: { error: 'Not found' } }
  return { status: 200, body: { challengeResponse: challengeResponse(code, token, deletionAddress(url.origin)) } }
}

export function connectUrl(creds: Creds, state: string): string {
  const keys = ebayKeys(creds.fields)
  const missing = missingKeys(keys)
  if (missing) throw new EbayError(missing, 400)
  return ebayConsentUrl(ebayEnvOf(creds.mode), keys, state)
}

/** The code eBay sent back, exchanged with the store's own app: the refresh token and when it ends are kept. */
export async function finishConnect<T extends Creds>(creds: T, code: string, now = Date.now()): Promise<T> {
  const grant = await exchangeEbayCode(ebayEnvOf(creds.mode), ebayKeys(creds.fields), code, now)
  return withVerificationToken({
    ...creds,
    fields: { ...creds.fields, refresh_token: grant.refreshToken, refresh_token_expires_at: grant.refreshExpiresAt },
  })
}
