import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { createSign } from 'crypto'
import { resolveTenant, resolveTenantId, billingTenantId, FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { centralDelhivery, centralRazorpay, centralShiprocket } from '@/lib/integrations/central'
import { clientSecretFor, isPlatformClient } from '@/lib/integrations/platform-clients'
import { platformAppAllowed } from '@/lib/integrations/own-apps'
import { controlPlanePool, getIntegrationCredential, saveIntegrationCredential, deleteIntegrationCredential } from '../tenant-registry'
import { decryptToken, encryptToken } from '../crypto/token-cipher'
import { CHANNEL_LABEL, type MarketplaceChannel, type MarketplaceMode } from '@/lib/marketplace/types'
import { marketplaceSpecs } from '@/lib/marketplace/channels'
import { loadGoogleServiceAccount } from '@/lib/shared/google-credentials'
import { PRODUCTION_SP_API_HOST } from '@/lib/amazon/sp-api-hosts'
import { resilientFetch } from '@jeffi/resilience'
import { isReviewRequest, slotProvider } from '@/lib/auth/review-request'

// Runtime credential resolution for external integrations. The rule is uniform: if there is a
// tenant in the AsyncLocalStorage context (a tenant-scoped request/job), use THAT tenant's
// stored+encrypted credentials — and if the tenant has NOT connected the provider, fail loudly.
// A tenant must NEVER fall through to the platform env creds (Jeffi's own Google/Amazon account),
// or an unconnected tenant would silently sync into Jeffi's Merchant Center / Seller account.
// The flagship (no tenant) connects through the same gear; its rows sit under the platform tenant
// id and are used first, with the env creds only as its fallback.
// The platform env fallback is reachable only off-tenant (getCurrentTenant() === null), i.e.
// Jeffi's own single-tenant use. This mirrors social/publisher.ts, which uses jeffiCreds() only
// when post.tenant_id === null.

export class IntegrationNotConnectedError extends Error {
  constructor(
    public provider: string,
    tenantId: string
  ) {
    super(`Integration '${provider}' is not connected for tenant ${tenantId}`)
    this.name = 'IntegrationNotConnectedError'
  }
}

export interface GoogleMerchantCreds {
  // Service-account creds; empty when the tenant connected with Google sign-in (refreshToken).
  clientEmail: string
  privateKey: string
  refreshToken?: string
  /** The store's own OAuth client the refresh token was issued to; the platform's when unset. */
  oauthClient?: GoogleOAuthApp
  merchantId: string
  // Merchant API primary API data source (`accounts/{id}/dataSources/{id}` or the bare id); found or created when unset.
  dataSource?: string
}

export interface AmazonCreds {
  clientId: string
  clientSecret: string
  refreshToken: string
  sellerId: string
  marketplaceId: string
  /** The SP-API host (region / sandbox) of a store's own connection; unset on the env fallback. */
  spApiHost?: string
}

/** Decrypt + parse a stored credential blob for a provider under a specific tenant, or null. */
export async function tenantConfigFor(tenantId: string, provider: string): Promise<Record<string, any> | null> {
  const row = await getIntegrationCredential(tenantId, provider)
  if (!row || row.status !== 'connected') return null
  try {
    return JSON.parse(decryptToken(row.config_enc))
  } catch {
    return null
  }
}

/** The current store's stored credential blob for a provider (the flagship's under the platform
 * tenant id), or null. The flagship falls back to env only when it has none stored. */
async function tenantConfig(provider: string): Promise<Record<string, any> | null> {
  const tenant = await resolveTenant()
  if (tenant) return tenantConfigFor(tenant.tenantId, provider)
  // The flagship's own connection, if any; an unreachable store falls back to env rather than failing.
  return tenantConfigFor(PLATFORM_TENANT_ID, provider).catch(() => null)
}

/** Resolve Google Merchant credentials: the tenant's own if connected. In a tenant context an
 * unconnected provider throws — it never falls back to the platform account. */
export async function resolveGoogleMerchantCreds(): Promise<GoogleMerchantCreds> {
  const tenant = await resolveTenant()
  const review = await isReviewRequest()
  const cfg = await tenantConfig(await slotProvider('google_merchant', review))
  if (cfg?.private_key && cfg?.client_email && cfg?.merchant_id) {
    return {
      clientEmail: cfg.client_email,
      privateKey: cfg.private_key.includes('\\n') ? cfg.private_key.replace(/\\n/g, '\n') : cfg.private_key,
      merchantId: String(cfg.merchant_id),
      dataSource: cfg.data_source ? String(cfg.data_source) : undefined,
    }
  }
  if (cfg?.oauth_refresh_token && cfg?.merchant_id) {
    const oauthClient = googleOAuthAppFrom(cfg)
    return {
      clientEmail: '',
      privateKey: '',
      refreshToken: String(cfg.oauth_refresh_token),
      ...(oauthClient ? { oauthClient } : {}),
      merchantId: String(cfg.merchant_id),
      dataSource: cfg.data_source ? String(cfg.data_source) : undefined,
    }
  }
  if (tenant) throw new IntegrationNotConnectedError('google_merchant', tenant.tenantId)
  // A review session never falls back to the platform's own account.
  if (review) throw new IntegrationNotConnectedError('google_merchant', PLATFORM_TENANT_ID)
  // Off-tenant only (Jeffi's own): env service-account + GMC_MERCHANT_ID; without a key the flagship
  // is not connected, like a store, rather than failing on a missing file.
  let sa: ReturnType<typeof loadGoogleServiceAccount>
  try {
    sa = loadGoogleServiceAccount()
  } catch {
    throw new IntegrationNotConnectedError('google_merchant', PLATFORM_TENANT_ID)
  }
  return {
    clientEmail: sa.client_email,
    privateKey: sa.private_key,
    merchantId: process.env.GMC_MERCHANT_ID || '5762156822',
    dataSource: process.env.GMC_DATA_SOURCE || undefined,
  }
}

/** A store's own Google OAuth client (the refresh token must have been issued to it). */
export interface GoogleOAuthApp {
  clientId: string
  clientSecret: string
}

/** The client from a stored blob's client_id/client_secret, or undefined. A platform client takes env's secret. */
export function googleOAuthAppFrom(cfg: Record<string, any> | null | undefined): GoogleOAuthApp | undefined {
  const clientSecret = cfg?.client_id ? clientSecretFor(cfg.client_id, cfg.client_secret) : ''
  return clientSecret ? { clientId: String(cfg!.client_id), clientSecret } : undefined
}

/** Exchange a refresh token for an access token, with the store's own OAuth client when given, else
 * the platform's. `scope` is what Google reports as granted to the token (space-separated), when it says. */
export async function googleOAuthAccessToken(
  refreshToken: string,
  what = 'Google',
  app?: GoogleOAuthApp | null
): Promise<{ token: string; expiresInSec: number; scope?: string }> {
  const clientId = app?.clientId || process.env.GOOGLE_OAUTH_CLIENT_ID
  const clientSecret = app?.clientId ? app.clientSecret : process.env.GOOGLE_OAUTH_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new Error('Google OAuth not configured')
  const res = await resilientFetch('google:oauth', 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.access_token) {
    const reason = data?.error_description || data?.error || 'token_refresh_failed'
    throw new Error(`${what} token refresh failed: ${reason}`)
  }
  return {
    token: String(data.access_token),
    expiresInSec: Number(data.expires_in) || 3600,
    ...(typeof data.scope === 'string' ? { scope: data.scope } : {}),
  }
}

const saTokenCache = new Map<string, { token: string; expiresAt: number }>()

/** Access token for a Google service account (JWT bearer grant) with the given scope. Cached per
 * account+scope until a minute before expiry. Same flow the Merchant sync uses for the flagship. */
export async function googleServiceAccountAccessToken(
  clientEmail: string,
  privateKey: string,
  scope: string
): Promise<{ token: string; expiresInSec: number }> {
  const key = `${clientEmail}|${scope}`
  const cached = saTokenCache.get(key)
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return { token: cached.token, expiresInSec: Math.floor((cached.expiresAt - Date.now()) / 1000) }
  }
  const now = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({ iss: clientEmail, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })
  ).toString('base64url')
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${payload}`)
  const jwt = `${header}.${payload}.${signer.sign(privateKey).toString('base64url')}`
  const res = await resilientFetch('google:oauth', 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.access_token) {
    throw new Error(`Google service account token failed: ${data?.error_description || data?.error || res.status}`)
  }
  const expiresInSec = Number(data.expires_in) || 3600
  saTokenCache.set(key, { token: String(data.access_token), expiresAt: Date.now() + expiresInSec * 1000 })
  return { token: String(data.access_token), expiresInSec }
}

export const GOOGLE_SHEETS_SCOPES = 'https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/drive.file'

export interface GoogleSheetsCreds {
  accessToken: string
  spreadsheetId: string | null
}

/** Exchange a tenant's stored Google Sheets refresh token for a short-lived access token, plus
 * the tenant's configured spreadsheet id. Distinct provider from google_merchant so connecting
 * Sheets (spreadsheets.readonly) does not clobber the Merchant Center Content-API token. Pass an
 * explicit `tenantId` for callers off the ALS context (e.g. the flagship admin, keyed to the
 * platform sentinel); when omitted, the current ALS tenant is used. A connected provider is
 * required either way — this never falls back to a platform Google account. */
export async function resolveGoogleSheetsCreds(tenantId?: string): Promise<GoogleSheetsCreds> {
  const id = tenantId ?? (await resolveTenantId())
  const cfg = id ? await tenantConfigFor(id, await slotProvider('google_sheets')) : null
  const spreadsheetId = cfg?.spreadsheet_id ? String(cfg.spreadsheet_id) : null
  // A service account the store shared its sheet with.
  if (cfg?.client_email && cfg?.private_key) {
    const key = String(cfg.private_key).replace(/\\n/g, '\n')
    const { token } = await googleServiceAccountAccessToken(String(cfg.client_email), key, GOOGLE_SHEETS_SCOPES)
    return { accessToken: token, spreadsheetId }
  }
  const refreshToken = cfg?.oauth_refresh_token
  if (refreshToken) {
    const { token } = await googleOAuthAccessToken(String(refreshToken), 'Google Sheets', googleOAuthAppFrom(cfg))
    return { accessToken: token, spreadsheetId }
  }
  throw new IntegrationNotConnectedError('google_sheets', id ?? 'platform')
}

export const GOOGLE_SHEETS_WRITE_SCOPE = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file'

export interface GoogleSheetsAccess {
  accessToken: string
  kind: 'service_account' | 'oauth'
  /** The address to share a sheet with as Editor (service account only). */
  serviceAccountEmail: string | null
}

/** Like resolveGoogleSheetsCreds, but says which kind of connection it is and asks a service account for a write scope.
 * An OAuth token keeps whatever scopes the connect flow was granted (spreadsheets.readonly + drive.file today). */
export async function resolveGoogleSheetsAccess(tenantId: string): Promise<GoogleSheetsAccess> {
  const cfg = await tenantConfigFor(tenantId, await slotProvider('google_sheets'))
  if (cfg?.client_email && cfg?.private_key) {
    const key = String(cfg.private_key).replace(/\\n/g, '\n')
    const { token } = await googleServiceAccountAccessToken(String(cfg.client_email), key, GOOGLE_SHEETS_WRITE_SCOPE)
    return { accessToken: token, kind: 'service_account', serviceAccountEmail: String(cfg.client_email) }
  }
  if (cfg?.oauth_refresh_token) {
    const { token } = await googleOAuthAccessToken(String(cfg.oauth_refresh_token), 'Google Sheets', googleOAuthAppFrom(cfg))
    return { accessToken: token, kind: 'oauth', serviceAccountEmail: null }
  }
  throw new IntegrationNotConnectedError('google_sheets', tenantId)
}

/** Resolve Amazon SP-API credentials: the tenant's own if connected. In a tenant context an
 * unconnected provider throws — it never falls back to the platform account. */
export async function resolveAmazonCreds(): Promise<AmazonCreds> {
  const tenant = await resolveTenant()
  const cfg = await tenantConfig('amazon_seller')
  if (cfg?.refresh_token && cfg?.client_id) {
    // A store's connection made on the platform app is not usable: stores bring their own.
    if (isPlatformClient(cfg.client_id) && !platformAppAllowed(tenant?.tenantId ?? PLATFORM_TENANT_ID, 'amazon_seller')) {
      throw new IntegrationNotConnectedError('amazon_seller', tenant?.tenantId ?? PLATFORM_TENANT_ID)
    }
    return {
      clientId: cfg.client_id,
      clientSecret: clientSecretFor(cfg.client_id, cfg.client_secret),
      refreshToken: cfg.refresh_token,
      sellerId: cfg.seller_id ?? '',
      marketplaceId: cfg.marketplace_id ?? (process.env.AMAZON_MARKETPLACE_ID || 'A21TJRUUN4KGV'),
      spApiHost: String(cfg.sp_api_host || process.env.AMAZON_SP_API_HOST || PRODUCTION_SP_API_HOST),
    }
  }
  if (tenant) throw new IntegrationNotConnectedError('amazon_seller', tenant.tenantId)
  return {
    clientId: process.env.AMAZON_LWA_CLIENT_ID || '',
    clientSecret: process.env.AMAZON_LWA_CLIENT_SECRET || '',
    refreshToken: process.env.AMAZON_LWA_REFRESH_TOKEN || '',
    sellerId: process.env.AMAZON_SELLER_ID || '',
    marketplaceId: process.env.AMAZON_MARKETPLACE_ID || 'A21TJRUUN4KGV',
  }
}

/** Resolve the Delhivery API token by the tenant's delivery mode (tenants.own_delhivery): own mode uses the
 * tenant's connected token and throws when it has none; platform mode (the flagship included) uses the central
 * account set in the controller. Without an explicit `tenantId` the billing tenant is used. A failed lookup throws. */
export async function resolveDelhiveryToken(tenantId?: string): Promise<string> {
  const id = tenantId ?? (await billingTenantId())
  if (await delhiveryIsOwn(id)) {
    const cfg = await tenantConfigFor(id, 'delhivery')
    if (!cfg?.token) throw new IntegrationNotConnectedError('delhivery', id)
    return String(cfg.token)
  }
  return (await centralDelhivery())?.token ?? ''
}

async function delhiveryIsOwn(tenantId: string): Promise<boolean> {
  const res = await controlPlanePool().query(`SELECT own_delhivery FROM tenants WHERE id = $1`, [tenantId])
  if (!res.rows[0]) throw new Error(`Could not read the delivery account for tenant ${tenantId}`)
  return res.rows[0].own_delhivery === true
}

/** True iff the tenant has a connected, non-empty Delhivery token of their own (ignoring the central
 * account). Mirrors RazorpayCreds.isOwn for the own_delhivery toggle guard: enabling own-Delhivery
 * without a connected token would leave the tenant unable to ship. */
export async function hasOwnDelhiveryToken(tenantId: string): Promise<boolean> {
  if (!tenantId) return false
  const cfg = await tenantConfigFor(tenantId, 'delhivery').catch(() => null)
  return !!cfg?.token
}

/** A courier added in the controller's provider registry: the store's own keys (tenant_integration_credentials
 *  'courier:<slug>') when it connected some, else the platform's, read from the env vars the registry row names
 *  (PROVIDER_* only). Values never leave the server. */
export async function resolveRegistryCourierCreds(
  slug: string,
  envNames: Record<string, string>,
  tenantId?: string
): Promise<{ values: Record<string, string>; isOwn: boolean }> {
  const id = tenantId ?? (await billingTenantId())
  const own = await tenantConfigFor(id, `courier:${slug}`).catch(() => null)
  if (own?.api_key) return { values: Object.fromEntries(Object.entries(own).map(([k, v]) => [k, String(v ?? '')])), isOwn: true }
  const values: Record<string, string> = {}
  for (const [field, env] of Object.entries(envNames ?? {})) {
    if (/^PROVIDER_[A-Z0-9_]{1,80}$/.test(env) && process.env[env]) values[field] = process.env[env] as string
  }
  return { values, isOwn: false }
}

export interface ShiprocketAuth {
  email: string
  password: string
  isOwn: boolean
}

async function shiprocketIsOwn(tenantId: string): Promise<boolean> {
  const res = await controlPlanePool().query(`SELECT own_shiprocket FROM tenants WHERE id = $1`, [tenantId])
  if (!res.rows[0]) throw new Error(`Could not read the delivery account for tenant ${tenantId}`)
  return res.rows[0].own_shiprocket === true
}

/** Resolve the Shiprocket API-user login by the tenant's mode (tenants.own_shiprocket): own mode uses the
 * tenant's saved email and password and throws when it has none; platform mode uses the central account
 * (env SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD). Null when the platform account isn't configured. */
export async function resolveShiprocketAuth(tenantId?: string): Promise<ShiprocketAuth | null> {
  const id = tenantId ?? (await billingTenantId())
  if (await shiprocketIsOwn(id)) {
    const cfg = await tenantConfigFor(id, 'shiprocket')
    if (!cfg?.email || !cfg?.password) throw new IntegrationNotConnectedError('shiprocket', id)
    return { email: String(cfg.email), password: String(cfg.password), isOwn: true }
  }
  const central = await centralShiprocket()
  return central ? { ...central, isOwn: false } : null
}

/** True iff the tenant has a saved Shiprocket email and password of their own (ignoring the central account). */
export async function hasOwnShiprocketAuth(tenantId: string): Promise<boolean> {
  if (!tenantId) return false
  const cfg = await tenantConfigFor(tenantId, 'shiprocket').catch(() => null)
  return !!(cfg?.email && cfg?.password)
}

export interface RazorpayCreds {
  key_id: string
  key_secret: string
  webhook_secret?: string
  isOwn: boolean
}

/** The store's saved Razorpay keys whatever its collection mode, or null. For callers that manage or
 * verify the keys themselves; payments go through resolveRazorpayCreds. */
export async function storedRazorpayKeys(tenantId: string): Promise<Omit<RazorpayCreds, 'isOwn'> | null> {
  const cfg = await tenantConfigFor(tenantId, 'razorpay')
  if (!cfg?.key_id || !cfg?.key_secret) return null
  return {
    key_id: String(cfg.key_id),
    key_secret: String(cfg.key_secret),
    webhook_secret: cfg.webhook_secret ? String(cfg.webhook_secret) : undefined,
  }
}

/** A store's PhonePe Business credentials (tenant_integration_credentials 'phonepe'); see infra/docs/PAYMENTS_UPI.md. */
export interface PhonePeCreds {
  env: 'sandbox' | 'production'
  client_id: string
  client_secret: string
  client_version: string
  merchant_id?: string
  webhook_username?: string
  webhook_password?: string
}

/** The store's saved PhonePe creds whatever its UPI mode, or null when none decrypt to a usable blob.
 * For the integrations card and the upi-mode guard; payments resolve through lib/payments/upi/creds. */
export async function storedPhonePeCreds(tenantId: string): Promise<PhonePeCreds | null> {
  const cfg = await tenantConfigFor(tenantId, 'phonepe')
  if (!cfg?.client_id || !cfg?.client_secret || !cfg?.client_version) return null
  return {
    env: cfg.env === 'production' ? 'production' : 'sandbox',
    client_id: String(cfg.client_id),
    client_secret: String(cfg.client_secret),
    client_version: String(cfg.client_version),
    merchant_id: cfg.merchant_id ? String(cfg.merchant_id) : undefined,
    webhook_username: cfg.webhook_username ? String(cfg.webhook_username) : undefined,
    webhook_password: cfg.webhook_password ? String(cfg.webhook_password) : undefined,
  }
}

/** A store's own Stripe account (tenant_integration_credentials 'stripe'): a restricted key and the webhook signing
 * secret. There is no platform key to fall back to. Whether the key may be used now is lib/payments/stripe's call. */
export interface StripeCreds {
  restricted_key: string
  webhook_secret?: string
}

export async function storedStripeCreds(tenantId: string): Promise<StripeCreds | null> {
  const cfg = await tenantConfigFor(tenantId, 'stripe')
  if (!cfg?.restricted_key) return null
  return { restricted_key: String(cfg.restricted_key), webhook_secret: cfg.webhook_secret ? String(cfg.webhook_secret) : undefined }
}

export interface PaypalCreds {
  client_id: string
  secret: string
  /** The webhook saving registered on the store's PayPal app. */
  webhook_id?: string
  /** The switch's mode the keys were saved and tested under. */
  mode?: string
}

export async function storedPaypalCreds(tenantId: string): Promise<PaypalCreds | null> {
  const cfg = await tenantConfigFor(tenantId, 'paypal')
  if (!cfg?.client_id || !cfg?.secret) return null
  return { client_id: String(cfg.client_id), secret: String(cfg.secret), webhook_id: cfg.webhook_id ? String(cfg.webhook_id) : undefined, mode: cfg.mode ? String(cfg.mode) : undefined }
}

const OWN_RZP_TTL_MS = 30_000
const ownRzp = new Map<string, { own: boolean; at: number }>()

// tenants.own_razorpay, cached briefly. Throws when it can't be read: guessing either way would
// collect into the wrong account.
async function collectsOnOwnAccount(tenantId: string): Promise<boolean> {
  if (tenantId === FLAGSHIP_TENANT_ID) return false // Jeffi Stores collects on the central account
  const hit = ownRzp.get(tenantId)
  if (hit && Date.now() - hit.at < OWN_RZP_TTL_MS) return hit.own
  const { rows } = await controlPlanePool().query(`SELECT own_razorpay FROM tenants WHERE id = $1`, [tenantId])
  const own = rows[0]?.own_razorpay === true
  ownRzp.set(tenantId, { own, at: Date.now() })
  return own
}

/** Resolve Razorpay API credentials: the tenant's own keys when it collects on its own account
 * (tenants.own_razorpay) and has saved them, else the central account (controller-saved, env fallback). Like Delhivery (and unlike
 * Google/Amazon) this FALLS BACK to the central account, because the platform collects on behalf of
 * every other tenant. Keys saved while the store is on the platform account are ignored, so they can't
 * divert payments away from Route. `isOwn` tells callers whether a tenant account is in use. Pass an
 * explicit `tenantId` for callers off the ALS context; when omitted, the current ALS tenant is used. */
export async function resolveRazorpayCreds(tenantId?: string): Promise<RazorpayCreds> {
  const id = tenantId ?? (await resolveTenantId())
  if (id && (await collectsOnOwnAccount(id))) {
    const keys = await storedRazorpayKeys(id)
    if (keys) return { ...keys, isOwn: true }
  }
  const c = await centralRazorpay()
  return { key_id: c?.key_id || '', key_secret: c?.key_secret || '', webhook_secret: c?.webhook_secret, isOwn: false }
}

// ── Marketplaces (Myntra, AJIO, Flipkart) ──────────────────────────────────────────────
// The seller's own partner credentials only; there is no platform account to fall back to. The
// flagship's sit under the platform tenant id. The blob also carries the push token we gave the
// marketplace (the previous one stays valid for 24 h after a rotate) and an optional IP allowlist.

export interface MarketplaceCreds {
  mode: MarketplaceMode
  fields: Record<string, string>
  push_token?: string
  push_token_prev?: string
  push_token_rotated_at?: string
  ip_allowlist?: string[]
  endpoints?: Record<string, string>
  /** Tokens an adapter must keep between runs (Myntra's refresh token). */
  session?: Record<string, string>
}

export const MARKETPLACE_PROVIDER = Object.fromEntries(marketplaceSpecs().map(c => [c.id, c.provider])) as Record<MarketplaceChannel, string>
const MARKETPLACE_MODES: MarketplaceMode[] = ['live', 'sandbox', 'mock']

const strRecord = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {}
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (x != null) out[k] = String(x)
  return out
}

function toMarketplaceCreds(cfg: Record<string, any>): MarketplaceCreds {
  const creds: MarketplaceCreds = {
    mode: MARKETPLACE_MODES.includes(cfg.mode) ? cfg.mode : 'live',
    fields: strRecord(cfg.fields),
  }
  if (cfg.push_token) creds.push_token = String(cfg.push_token)
  if (cfg.push_token_prev) creds.push_token_prev = String(cfg.push_token_prev)
  if (cfg.push_token_rotated_at) creds.push_token_rotated_at = String(cfg.push_token_rotated_at)
  if (Array.isArray(cfg.ip_allowlist)) creds.ip_allowlist = cfg.ip_allowlist.map(String).filter(Boolean)
  if (cfg.endpoints) creds.endpoints = strRecord(cfg.endpoints)
  if (cfg.session) creds.session = strRecord(cfg.session)
  return creds
}

const marketplaceTenant = async (tenantId?: string) => tenantId ?? (await resolveTenantId()) ?? PLATFORM_TENANT_ID

/** The store's marketplace credentials, or null when it has not connected the marketplace. */
export async function resolveMarketplaceCreds(channel: MarketplaceChannel, tenantId?: string): Promise<MarketplaceCreds | null> {
  const tenant = await marketplaceTenant(tenantId)
  const cfg = await tenantConfigFor(tenant, MARKETPLACE_PROVIDER[channel])
  if (!cfg) return null
  const creds = toMarketplaceCreds(cfg)
  // A store's Flipkart sign-in on the platform app (none saved, or a platform client id) is not connected: stores bring their own.
  const f = creds.fields
  if (channel === 'flipkart' && f.refresh_token && (!f.client_id || isPlatformClient(f.client_id)) && !platformAppAllowed(tenant, 'flipkart')) {
    const { refresh_token: _t, client_id: _i, client_secret: _s, ...rest } = f
    creds.fields = rest
  }
  return creds
}

export async function saveMarketplaceCreds(channel: MarketplaceChannel, creds: MarketplaceCreds, tenantId?: string): Promise<void> {
  const clean = toMarketplaceCreds(creds as unknown as Record<string, any>)
  await saveIntegrationCredential({
    tenantId: await marketplaceTenant(tenantId),
    provider: MARKETPLACE_PROVIDER[channel],
    label: CHANNEL_LABEL[channel],
    configEnc: encryptToken(JSON.stringify(clean)),
    meta: { mode: clean.mode, has_push_token: !!clean.push_token, push_token_rotated_at: clean.push_token_rotated_at ?? null },
  })
}

export async function deleteMarketplaceCreds(channel: MarketplaceChannel, tenantId?: string): Promise<void> {
  await deleteIntegrationCredential(await marketplaceTenant(tenantId), MARKETPLACE_PROVIDER[channel])
}
