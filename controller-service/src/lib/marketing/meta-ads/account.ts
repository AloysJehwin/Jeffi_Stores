import crypto from 'crypto'
import { buildOAuthUrl, findMetaConfig, platformMetaAppIdInvalid } from '@/lib/catalog/meta'
import { controllerBaseUrl } from '@/lib/controller-auth/emails'
import { oauthRedirectUri } from '@/lib/integrations/oauth'
import { disconnectMetaAds, listAdAccounts, metaAdsGraph, readMetaAdsConfig, saveMetaAdsConfig, type AdAccount } from '@/lib/meta-ads/client'
import { metaPageForAds } from '@/lib/meta-ads/creative'
import { ECOM_META_ADS_PATH, ecomMetaAdsWriteMode } from '@/lib/meta-ads/owner'
import { signAdminState } from '@/lib/shared/oauth-state'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'

// Ecom's own Meta ad account (ecom.jeffistores.in advertising the platform). One encrypted tenant_integration_credentials
// row (provider 'meta_ads') under the ecom owner id; the platform Meta app signs in, and the mads_* tables are never used.
// Writes reach Meta only with ECOM_META_ADS_WRITES=live (lib/meta-ads/owner); otherwise they are validated and logged.

export const ecomMetaAdsPageUrl = () => `${controllerBaseUrl()}${ECOM_META_ADS_PATH}`

export interface EcomMetaAdsStatus {
  env: { ready: boolean; invalidAppId: boolean }
  connected: boolean
  /** Signed in with Facebook; an ad account still has to be picked. */
  needsAccount: boolean
  adAccountId: string | null
  adAccountName: string | null
  currency: string | null
  tokenExpiresAt: string | null
  granted: string[] | null
  page: { id: string; name: string | null; instagram: boolean } | null
  writeMode: 'live' | 'validate'
  redirectUri: string
}

export async function ecomMetaAdsStatus(): Promise<EcomMetaAdsStatus> {
  const [app, cfg, page] = await Promise.all([
    findMetaConfig(ECOM_SOCIAL_OWNER, 'platform').catch(() => null),
    readMetaAdsConfig(ECOM_SOCIAL_OWNER),
    metaPageForAds(ECOM_SOCIAL_OWNER).catch(() => null),
  ])
  return {
    env: { ready: !!app && !!process.env.CRON_SECRET, invalidAppId: !app && platformMetaAppIdInvalid() },
    connected: !!cfg?.ad_account_id,
    needsAccount: !!cfg && !cfg.ad_account_id,
    adAccountId: cfg?.ad_account_id ?? null,
    adAccountName: cfg?.ad_account_name ?? null,
    currency: cfg?.currency ?? null,
    tokenExpiresAt: cfg?.token_expires_at ?? null,
    granted: cfg?.granted ?? null,
    page: page ? { id: page.pageId, name: page.pageName, instagram: !!page.igUserId } : null,
    writeMode: ecomMetaAdsWriteMode(),
    redirectUri: oauthRedirectUri('meta_ads'),
  }
}

/** The platform Meta app's dialog for ecom's ad account, or why it cannot open. */
export async function ecomMetaAdsAuthorizeUrl(): Promise<{ url: string } | { error: 'not_configured' | 'invalid_app_id' }> {
  const cfg = await findMetaConfig(ECOM_SOCIAL_OWNER, 'platform')
  if (!cfg || !process.env.CRON_SECRET) return { error: !cfg && platformMetaAppIdInvalid() ? 'invalid_app_id' : 'not_configured' }
  const state = signAdminState({
    tenantId: ECOM_SOCIAL_OWNER,
    provider: 'meta_ads',
    nonce: crypto.randomBytes(8).toString('hex'),
    returnBase: controllerBaseUrl(),
    metaApp: 'platform',
  })
  return { url: buildOAuthUrl(cfg, oauthRedirectUri('meta_ads'), state, 'ads') }
}

export async function listEcomAdAccounts(): Promise<AdAccount[]> {
  const cfg = await readMetaAdsConfig(ECOM_SOCIAL_OWNER)
  if (!cfg?.access_token) throw new Error('Sign in with Facebook first.')
  return listAdAccounts(cfg.access_token)
}

/** Pick the ad account the sign-in reaches. */
export async function selectEcomAdAccount(adAccountId: string): Promise<AdAccount> {
  const cfg = await readMetaAdsConfig(ECOM_SOCIAL_OWNER)
  if (!cfg?.access_token) throw new Error('Sign in with Facebook first.')
  const id = adAccountId.startsWith('act_') ? adAccountId : `act_${adAccountId}`
  const acct = (await listAdAccounts(cfg.access_token)).find(a => a.id === id)
  if (!acct) throw new Error('That ad account is not reachable with this sign-in.')
  await saveMetaAdsConfig(ECOM_SOCIAL_OWNER, { ...cfg, ad_account_id: acct.id, ad_account_name: acct.name, currency: acct.currency })
  return acct
}

export const disconnectEcomMetaAds = () => disconnectMetaAds(ECOM_SOCIAL_OWNER)

/** A Graph client for ecom's account; throws IntegrationNotConnectedError. */
export const ecomMetaAdsGraph = () => metaAdsGraph(ECOM_SOCIAL_OWNER)
