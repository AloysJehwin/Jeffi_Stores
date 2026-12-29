// The platform's OAuth clients come from env (the secret stores) only. A connection made before that rule may
// still hold a copy of a platform pair next to its tokens: env wins for those.

// The families of lib/integrations/own-apps, which this file must not import: every app reaches it.
type Family = 'google' | 'amazon_seller' | 'amazon_ads' | 'flipkart' | 'pinterest' | 'linkedin' | 'x'

/** Env keys of the platform app for each family. */
export const PLATFORM_APP_ENV: Record<Family, { clientId: string; clientSecret: string; applicationId?: string }> = {
  google: { clientId: 'GOOGLE_OAUTH_CLIENT_ID', clientSecret: 'GOOGLE_OAUTH_CLIENT_SECRET' },
  amazon_seller: { clientId: 'AMAZON_LWA_APP_CLIENT_ID', clientSecret: 'AMAZON_LWA_APP_CLIENT_SECRET', applicationId: 'AMAZON_SP_APP_ID' },
  amazon_ads: { clientId: 'AMAZON_ADS_CLIENT_ID', clientSecret: 'AMAZON_ADS_CLIENT_SECRET' },
  flipkart: { clientId: 'FLIPKART_APP_ID', clientSecret: 'FLIPKART_APP_SECRET' },
  pinterest: { clientId: 'PINTEREST_APP_ID', clientSecret: 'PINTEREST_APP_SECRET' },
  linkedin: { clientId: 'LINKEDIN_CLIENT_ID', clientSecret: 'LINKEDIN_CLIENT_SECRET' },
  x: { clientId: 'X_CLIENT_ID', clientSecret: 'X_CLIENT_SECRET' },
}

const clean = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^["']+|["']+$/g, '').trim() : '')

const platformEnvFor = (clientId: unknown) => {
  const id = clean(clientId)
  return id ? Object.values(PLATFORM_APP_ENV).find(env => clean(process.env[env.clientId]) === id) : undefined
}

/** Whether this client id is one of the platform's own. */
export const isPlatformClient = (clientId: unknown): boolean => !!platformEnvFor(clientId)

/** The secret to use with a saved client id: env's for a platform client, else the saved one. */
export function clientSecretFor(clientId: unknown, saved: unknown): string {
  const env = platformEnvFor(clientId)
  if (env) return clean(process.env[env.clientSecret])
  return typeof saved === 'string' ? saved : ''
}
