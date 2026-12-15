import crypto from 'crypto'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { deleteIntegrationCredential, getIntegrationCredential } from '@/lib/tenant-registry'
import {
  GOOGLE_ADS_SCOPE,
  credsFromConfig,
  googleAdsClientFromCreds,
  googleAdsEnvStatus,
  managerClient,
  readAdsConfigRow,
  saveAdsConfigRow,
  type AdsConnectedVia,
  type GoogleAdsConfig,
  type GoogleAdsCreds,
} from '@/lib/google-ads/credentials'
import { GoogleAdsClient, formatCustomerId, isValidCustomerId, normalizeCustomerId } from '@/lib/google-ads/client'
import { listSelectableAccounts, verifyAccount, type AdsAccountListing } from '@/lib/google-ads/accounts'
import { exchangeAdsCode } from '@/lib/google-ads/oauth-callback'
import { DATA_MANAGER_SCOPE } from '@/lib/google-ads/conversions/data-manager'
import { platformApp } from '@/lib/integrations/own-apps'
import { signAdminState, verifyAdminState } from '@/lib/shared/oauth-state'
import { controllerBaseUrl } from '@/lib/controller-auth/emails'

// Ecom's own Google Ads account (ecom.jeffistores.in advertising the platform), apart from the flagship store's account
// in the admin. One encrypted tenant_integration_credentials row under the platform key, provider 'google_ads_ecom';
// the developer token, OAuth client and manager token stay platform secrets in env.
//
// Writes go to Google only in live mode: a Google test account, or ECOM_GOOGLE_ADS_WRITES=live. Anywhere else every
// write is sent with validateOnly, so development never creates a campaign or spends money.

export const ECOM_ADS_PROVIDER = 'google_ads_ecom'
export const ECOM_ADS_KEY = PLATFORM_TENANT_ID
const LABEL = 'Google Ads (ecom)'
const STATE_OWNER = 'controller'
const STATE_PROVIDER = 'ctl_ecom_google_ads'
// The public path: middleware serves controller.<root>/x from /controller/x, so a /controller prefix here 404s.
export const ECOM_ADS_PAGE = '/marketing/google-ads'
export const ECOM_ADS_CALLBACK = '/api/controller/marketing/google-ads/callback'

export const ecomAdsRedirectUri = () => `${controllerBaseUrl()}${ECOM_ADS_CALLBACK}`
export const ecomAdsPageUrl = () => `${controllerBaseUrl()}${ECOM_ADS_PAGE}`

export type WriteMode = 'live' | 'validate'

export const readEcomAdsConfig = () => readAdsConfigRow(ECOM_ADS_KEY, ECOM_ADS_PROVIDER)
export const saveEcomAdsConfig = (cfg: GoogleAdsConfig, meta: Record<string, any> = {}) =>
  saveAdsConfigRow(ECOM_ADS_KEY, ECOM_ADS_PROVIDER, LABEL, cfg, meta)
export const deleteEcomAdsConfig = () => deleteIntegrationCredential(ECOM_ADS_KEY, ECOM_ADS_PROVIDER)

export function writeModeFor(testAccount: boolean, env: Record<string, string | undefined> = process.env): WriteMode {
  return testAccount || env.ECOM_GOOGLE_ADS_WRITES === 'live' ? 'live' : 'validate'
}

export interface EcomAdsStatus {
  env: { developerToken: boolean; oauthClient: boolean; manager: boolean; ready: boolean; missing: string[] }
  connected: boolean
  /** Signed in with Google; an account still has to be picked. */
  needsAccount: boolean
  connectedVia: AdsConnectedVia | null
  customerId: string | null
  accountName: string | null
  currency: string | null
  timeZone: string | null
  testAccount: boolean
  /** Conversion uploads need the Data Manager scope; null when unknown. */
  dataManager: boolean | null
  writeMode: WriteMode
  managerId: string | null
  redirectUri: string
}

export async function ecomAdsStatus(): Promise<EcomAdsStatus> {
  const e = googleAdsEnvStatus()
  const google = !!platformApp('google')
  const row = await getIntegrationCredential(ECOM_ADS_KEY, ECOM_ADS_PROVIDER).catch(() => null)
  const meta = row?.status === 'connected' ? (row.meta ?? {}) : {}
  const customerId = (meta.customer_id as string | null) ?? null
  const testAccount = meta.test_account === true
  return {
    env: {
      developerToken: e.developerToken,
      oauthClient: google,
      manager: !!e.managerId && e.managerRefreshToken,
      ready: e.developerToken && (google || (!!e.managerId && e.managerRefreshToken)),
      missing: e.missing,
    },
    connected: !!row && row.status === 'connected' && !!customerId,
    needsAccount: !!row && row.status === 'connected' && !customerId,
    connectedVia: (meta.connected_via as AdsConnectedVia | undefined) ?? null,
    customerId: customerId ? formatCustomerId(customerId) : null,
    accountName: (meta.account_name as string | null) ?? null,
    currency: (meta.currency as string | null) ?? null,
    timeZone: (meta.time_zone as string | null) ?? null,
    testAccount,
    dataManager: typeof meta.data_manager === 'boolean' ? meta.data_manager : null,
    writeMode: writeModeFor(testAccount),
    managerId: e.managerId ? formatCustomerId(e.managerId) : null,
    redirectUri: ecomAdsRedirectUri(),
  }
}

/** Credentials for ecom's account; null when it is not connected (no account picked yet included). */
export async function ecomAdsCreds(): Promise<GoogleAdsCreds | null> {
  const cfg = await readEcomAdsConfig()
  if (!cfg?.customer_id) return null
  try {
    return credsFromConfig(cfg, ECOM_ADS_KEY)
  } catch {
    return null
  }
}

/** A client for ecom's account, plus whether writes are live; throws IntegrationNotConnectedError. */
export async function ecomAdsClient(): Promise<{ ads: GoogleAdsClient; creds: GoogleAdsCreds; writeMode: WriteMode }> {
  const cfg = await readEcomAdsConfig()
  const creds = credsFromConfig(cfg, ECOM_ADS_KEY)
  const row = await getIntegrationCredential(ECOM_ADS_KEY, ECOM_ADS_PROVIDER).catch(() => null)
  return { ads: googleAdsClientFromCreds(creds), creds, writeMode: writeModeFor(row?.meta?.test_account === true) }
}

/** Where offline conversions go: ecom's account when connected; 'validate' while it takes no live writes. */
export async function ecomUploadCreds(): Promise<GoogleAdsCreds | 'validate' | null> {
  const creds = await ecomAdsCreds()
  if (!creds) return null
  const row = await getIntegrationCredential(ECOM_ADS_KEY, ECOM_ADS_PROVIDER)
  return writeModeFor(row?.meta?.test_account === true) === 'live' ? creds : 'validate'
}

// ── Google sign-in ──────────────────────────────────────────────────────────

export function ecomAdsAuthorizeUrl(userId: string, email?: string | null): string | null {
  const app = platformApp('google')
  if (!app) return null
  const state = signAdminState({
    tenantId: STATE_OWNER,
    provider: STATE_PROVIDER,
    nonce: crypto.randomBytes(8).toString('hex'),
    adminId: userId,
  })
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', app.clientId)
  url.searchParams.set('redirect_uri', ecomAdsRedirectUri())
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', `${GOOGLE_ADS_SCOPE} ${DATA_MANAGER_SCOPE}`)
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', 'select_account consent')
  url.searchParams.set('state', state)
  if (email) url.searchParams.set('login_hint', email)
  return url.toString()
}

/** The signed state of an ecom Ads sign-in, or null. userId: only the member who started it may finish it. */
export function verifyEcomAdsState(raw: string | null | undefined, userId?: string) {
  const s = raw ? verifyAdminState(raw) : null
  if (!s || s.provider !== STATE_PROVIDER || s.tenantId !== STATE_OWNER) return null
  if (userId !== undefined && s.adminId !== userId) return null
  return s
}

/** Store the sign-in's refresh token as a pending connection; the account is picked next. */
export async function finishEcomAdsOAuth(code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const app = platformApp('google')
  if (!app) return { ok: false, error: 'not_configured' }
  const got = await exchangeAdsCode(code, app, ecomAdsRedirectUri())
  if ('error' in got) return { ok: false, error: got.error }
  // Issued to the platform client, which GoogleAdsClient uses by default: no client fields are stored.
  await saveEcomAdsConfig({ oauth_refresh_token: got.refreshToken, connected_via: 'oauth', ...(got.scopes ? { scopes: got.scopes } : {}) })
  return { ok: true }
}

export async function listEcomAccounts(): Promise<AdsAccountListing> {
  const cfg = await readEcomAdsConfig()
  if (!cfg?.oauth_refresh_token) throw new Error('Sign in with Google first.')
  const base = new GoogleAdsClient({ refreshToken: cfg.oauth_refresh_token, customerId: '0', retryDelays: [] })
  return listSelectableAccounts(base)
}

const accountMeta = (info: Awaited<ReturnType<typeof verifyAccount>>) => ({
  account_name: info.descriptive_name,
  currency: info.currency_code,
  time_zone: info.time_zone,
  test_account: info.test_account,
})

/** Pick the account the sign-in reaches; read once to make sure it is a client account. */
export async function selectEcomAccount(customerId: string, loginCustomerId?: string | null) {
  const cfg = await readEcomAdsConfig()
  if (!cfg?.oauth_refresh_token) throw new Error('Sign in with Google first.')
  const id = normalizeCustomerId(customerId)
  const login = normalizeCustomerId(loginCustomerId) || null
  if (!isValidCustomerId(id)) throw new Error('Enter a 10-digit Google Ads customer id.')
  const info = await verifyAccount(new GoogleAdsClient({ refreshToken: cfg.oauth_refresh_token, customerId: id, loginCustomerId: login, retryDelays: [] }))
  await saveEcomAdsConfig({ ...cfg, customer_id: id, login_customer_id: login ?? undefined, connected_via: 'oauth' }, accountMeta(info))
  return info
}

/** Use the platform manager account (MCC) for an account already linked under it. Sends no link invitation. */
export async function linkEcomUnderManager(customerId: string) {
  const id = normalizeCustomerId(customerId)
  if (!isValidCustomerId(id)) throw new Error('Enter a 10-digit Google Ads customer id.')
  const mcc = managerClient({ retryDelays: [] })
  if (!mcc) throw new Error('The platform manager account is not configured.')
  let info: Awaited<ReturnType<typeof verifyAccount>>
  try {
    info = await verifyAccount(mcc.forCustomer(id))
  } catch (e) {
    throw new Error(
      `The manager account ${formatCustomerId(mcc.customerId)} cannot read ${formatCustomerId(id)} yet. Link the account under it in Google Ads first. (${String((e as any)?.message ?? e).slice(0, 160)})`
    )
  }
  await saveEcomAdsConfig({ connected_via: 'manager', customer_id: id }, accountMeta(info))
  return info
}
