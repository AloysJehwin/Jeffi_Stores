import { decryptToken, encryptToken } from '@/lib/crypto/token-cipher'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { deleteIntegrationCredential, getIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry/integrations'
import { PLATFORM_APP_ENV, isPlatformClient } from './platform-clients'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'

// OAuth apps per integration family (Meta keeps its own in lib/catalog/meta). A store signs in with
// its own app saved in its admin portal; for Google only, without one, with the platform's, which comes
// from env (the secret stores) only. The platform owner saves none. Tokens stay per store either way; only the app
// that shows the consent screen changes. The app that signed a store in is recorded in the OAuth
// state, and a store's own app is stored with its tokens, so code exchange and refresh use it.

export { PLATFORM_APP_ENV }

export const OWN_APP_FAMILIES = ['google', 'amazon_seller', 'amazon_ads', 'flipkart', 'pinterest', 'linkedin', 'x'] as const
export type OwnAppFamily = (typeof OWN_APP_FAMILIES)[number]
export type AppSource = 'own' | 'platform'

export interface OAuthApp {
  clientId: string
  clientSecret: string
  /** Amazon SP-API: the app's application id (amzn1.sp.solution…), which the consent URL names. */
  applicationId?: string | null
}

export const isOwnAppFamily = (v: unknown): v is OwnAppFamily => typeof v === 'string' && (OWN_APP_FAMILIES as readonly string[]).includes(v)

export const OWN_APP_LABEL: Record<OwnAppFamily, string> = {
  google: 'Google OAuth client',
  amazon_seller: 'Amazon Selling Partner app',
  amazon_ads: 'Amazon Ads (Login with Amazon) app',
  flipkart: 'Flipkart partner app',
  pinterest: 'Pinterest app',
  linkedin: 'LinkedIn app',
  x: 'X app',
}

/** Which family's app signs a store in to each social network. */
export const NETWORK_APP_FAMILY: Record<'gbp' | 'youtube' | 'pinterest' | 'linkedin' | 'x', OwnAppFamily> = {
  gbp: 'google',
  youtube: 'google',
  pinterest: 'pinterest',
  linkedin: 'linkedin',
  x: 'x',
}

const providerKey = (family: OwnAppFamily) => `oauth_app:${family}`
const clean = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^["']+|["']+$/g, '').trim() : '')

// Only Google (and Meta, in lib/catalog/meta) are shared platform apps that stores sign in through. Every
// other vendor is store-own: a store connects with its own app, and the platform's app serves the flagship only.
// The ecom social owner (lib/social/owner) acts for the platform owner.
const SHARED_PLATFORM_APPS: readonly OwnAppFamily[] = ['google']

/** Whether this owner may sign in with the platform app of a family. */
export const platformAppAllowed = (tenantId: string | null | undefined, family: OwnAppFamily) =>
  SHARED_PLATFORM_APPS.includes(family) || tenantId === PLATFORM_TENANT_ID || tenantId === ECOM_SOCIAL_OWNER

/** The env app, or null when its keys are not all set. */
export function platformApp(family: OwnAppFamily): OAuthApp | null {
  const env = PLATFORM_APP_ENV[family]
  const clientId = clean(process.env[env.clientId])
  const clientSecret = clean(process.env[env.clientSecret])
  const applicationId = env.applicationId ? clean(process.env[env.applicationId]) : null
  if (!clientId || !clientSecret || (env.applicationId && !applicationId)) return null
  return { clientId, clientSecret, ...(env.applicationId ? { applicationId } : {}) }
}

export async function readOwnApp(tenantId: string, family: OwnAppFamily): Promise<OAuthApp | null> {
  if (tenantId === PLATFORM_TENANT_ID) return null
  const row = await getIntegrationCredential(tenantId, providerKey(family)).catch(() => null)
  if (!row || row.status !== 'connected') return null
  try {
    const j = JSON.parse(decryptToken(row.config_enc))
    const clientId = clean(j?.clientId)
    const clientSecret = clean(j?.clientSecret)
    if (!clientId || !clientSecret) return null
    const applicationId = clean(j?.applicationId) || null
    if (family === 'amazon_seller' && !applicationId) return null
    return { clientId, clientSecret, ...(applicationId ? { applicationId } : {}) }
  } catch {
    return null
  }
}

export async function saveOwnApp(tenantId: string, family: OwnAppFamily, app: OAuthApp): Promise<void> {
  if (tenantId === PLATFORM_TENANT_ID) throw new Error('The platform app comes from the secret stores only')
  await saveIntegrationCredential({
    tenantId,
    provider: providerKey(family),
    label: OWN_APP_LABEL[family],
    configEnc: encryptToken(JSON.stringify(app)),
    meta: { client_id: app.clientId, application_id: app.applicationId ?? null },
  })
}

export async function deleteOwnApp(tenantId: string, family: OwnAppFamily): Promise<void> {
  await deleteIntegrationCredential(tenantId, providerKey(family))
}

/** The app a store signs in with: its own when saved, else the platform's; null when neither exists. */
export async function resolveOAuthApp(
  tenantId: string | null | undefined,
  family: OwnAppFamily
): Promise<{ app: OAuthApp; source: AppSource } | null> {
  const own = tenantId ? await readOwnApp(tenantId, family) : null
  if (own) return { app: own, source: 'own' }
  const platform = platformAppAllowed(tenantId, family) ? platformApp(family) : null
  return platform ? { app: platform, source: 'platform' } : null
}

/** The app recorded in an OAuth state (the one that opened the consent screen), for the code exchange. */
export async function appForSource(tenantId: string | null | undefined, family: OwnAppFamily, source: AppSource | undefined): Promise<OAuthApp | null> {
  if (source === 'own') return tenantId ? readOwnApp(tenantId, family) : null
  return platformAppAllowed(tenantId, family) ? platformApp(family) : null
}

/** The fields to store with a connection's tokens so refresh uses the app that issued them: a store's own
 * app; nothing for a platform app, which refresh takes from env. */
export function appFieldsForTokens(app: OAuthApp | null, _source?: AppSource): { client_id?: string; client_secret?: string } {
  return app && !isPlatformClient(app.clientId) ? { client_id: app.clientId, client_secret: app.clientSecret } : {}
}
