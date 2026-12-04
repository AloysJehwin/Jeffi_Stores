import { platformOAuthBaseUrl } from '@/lib/catalog/brand'

// SP-API website authorization: our start step sends the seller to the Seller Central consent page,
// Amazon then calls our Log-in URI, which sends the seller back to amazon_callback_uri with our signed
// state; the code arrives at the redirect URI.

export const AMAZON_LOGIN_PATH = '/api/admin/integrations/amazon/login'
export const AMAZON_STATE_COOKIE = 'amz_oauth_state'
export const AMAZON_STATE_COOKIE_PATH = '/api/admin/integrations/amazon'

/** The Log-in URI to register on the SP-API app. */
export const amazonLoginUri = () => `${platformOAuthBaseUrl()}${AMAZON_LOGIN_PATH}`

const sellerCentral = () => process.env.AMAZON_SELLER_CENTRAL_URL || 'https://sellercentral.amazon.in'
const SELLER_CENTRAL_HOSTS = ['sellercentral.amazon.in', 'sellercentral.amazon.com', 'sellercentral-europe.amazon.com']

export function amazonConsentUrl(applicationId: string, state: string): string {
  const url = new URL('/apps/authorize/consent', sellerCentral())
  url.searchParams.set('application_id', applicationId)
  url.searchParams.set('state', state)
  if (process.env.AMAZON_SP_APP_DRAFT === 'true') url.searchParams.set('version', 'beta')
  return url.toString()
}

/** amazon_callback_uri comes from the query string, so it is followed only to Seller Central. */
export function isSellerCentralUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.username || u.password) return false
    if (u.origin === new URL(sellerCentral()).origin) return true
    return u.protocol === 'https:' && SELLER_CENTRAL_HOSTS.includes(u.host)
  } catch {
    return false
  }
}
