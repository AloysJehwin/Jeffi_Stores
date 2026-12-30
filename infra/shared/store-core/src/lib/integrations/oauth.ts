import type { NextRequest } from 'next/server'
import { platformOAuthBaseUrl, platformAdminUrl, currentAdminBaseUrl, currentAdminBaseUrlAsync } from '@/lib/catalog/brand'
import { getTenant } from '@/lib/tenant-registry'
import { safeReturnBase, type AdminOAuthState } from '@/lib/shared/oauth-state'
import { isCustomAdminHost, isTenantAdminHost } from '@/lib/tenancy/admin-host'
import { readOwnMetaApp } from '@/lib/catalog/meta'
import { PLATFORM_APP_ENV, platformAppAllowed, readOwnApp, type OwnAppFamily } from './own-apps'

// Store-admin OAuth connect flows. Every provider redirects to ONE fixed platform host (one URI
// registered per provider covers every tenant); the signed state carries the tenant, and the
// callback sends the user back to that tenant's own admin.

// Flagship credentials are keyed to this sentinel tenant (see lib/import/jobs.ts); its admin is the platform one.
const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'

export type OAuthProvider = 'google_merchant' | 'amazon_seller' | 'meta' | 'google_ads' | 'amazon_ads' | 'meta_ads' | 'flipkart_seller'

export const OAUTH_CALLBACK_PATHS: Record<OAuthProvider, string> = {
  google_merchant: '/api/admin/integrations/google/callback',
  amazon_seller: '/api/admin/integrations/amazon/callback',
  meta: '/api/admin/social/callback',
  // Shares the Google callback; the route dispatches on state.provider (one URI for both Google flows).
  google_ads: '/api/admin/integrations/google/callback',
  amazon_ads: '/api/admin/integrations/amazon-ads/callback',
  meta_ads: '/api/admin/integrations/meta-ads/callback',
  flipkart_seller: '/api/admin/flipkart/oauth/callback',
}

const REQUIRED_ENV: Record<OAuthProvider, string[]> = {
  google_merchant: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'CRON_SECRET'],
  amazon_seller: ['AMAZON_SP_APP_ID', 'AMAZON_LWA_APP_CLIENT_ID', 'AMAZON_LWA_APP_CLIENT_SECRET', 'CRON_SECRET'],
  meta: ['META_APP_ID', 'META_APP_SECRET', 'CRON_SECRET'],
  google_ads: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_ADS_DEVELOPER_TOKEN', 'CRON_SECRET'],
  amazon_ads: ['AMAZON_ADS_CLIENT_ID', 'AMAZON_ADS_CLIENT_SECRET', 'CRON_SECRET'],
  meta_ads: ['META_APP_ID', 'META_APP_SECRET', 'CRON_SECRET'],
  flipkart_seller: ['FLIPKART_APP_ID', 'FLIPKART_APP_SECRET', 'CRON_SECRET'],
}

export function oauthRedirectUri(provider: OAuthProvider): string {
  return `${platformOAuthBaseUrl()}${OAUTH_CALLBACK_PATHS[provider]}`
}

export interface OAuthProviderInfo {
  enabled: boolean
  redirectUri: string
}

/** Whether the platform has the app credentials for a provider's OAuth flow, and the redirect URI
 * that must be registered in that provider's developer console. `ownKeys` are required keys the
 * store supplies itself (e.g. its own GOOGLE_ADS_DEVELOPER_TOKEN). */
export function oauthProviderInfo(provider: OAuthProvider, ownKeys: string[] = []): OAuthProviderInfo {
  // Admin panels receive this: never name the env vars that are unset.
  const enabled = REQUIRED_ENV[provider].every(k => !!process.env[k] || ownKeys.includes(k))
  return { enabled, redirectUri: oauthRedirectUri(provider) }
}

const PROVIDER_FAMILY: Partial<Record<OAuthProvider, OwnAppFamily>> = {
  google_merchant: 'google',
  google_ads: 'google',
  amazon_seller: 'amazon_seller',
  amazon_ads: 'amazon_ads',
  flipkart_seller: 'flipkart',
}

/** Sign-in for a store on any provider with an own-app family: enabled when the store saved its own
 * app or the platform keys are set and it may use them (Meta has metaOAuthInfo). */
export async function storeOAuthInfo(provider: OAuthProvider, tenantId: string | null | undefined, ownKeys: string[] = []): Promise<OAuthProviderInfo & { ownApp: boolean }> {
  const family = PROVIDER_FAMILY[provider]
  // The store's own app satisfies the app keys.
  const ownApp = family && tenantId ? !!(await readOwnApp(tenantId, family)) : false
  const appKeys = family && ownApp ? [PLATFORM_APP_ENV[family].clientId, PLATFORM_APP_ENV[family].clientSecret, PLATFORM_APP_ENV[family].applicationId ?? ''] : []
  const info = oauthProviderInfo(provider, [...ownKeys, ...appKeys])
  const appOk = ownApp || !family || platformAppAllowed(tenantId, family)
  return { ...info, enabled: info.enabled && appOk, ownApp }
}

/** Meta sign-in for a store: enabled when it has its own Meta app or the platform keys are set.
 * `platformOwner`: there is no own app to offer, the platform's comes from the secret stores. */
export async function metaOAuthInfo(
  provider: 'meta' | 'meta_ads',
  tenantId: string | null | undefined
): Promise<OAuthProviderInfo & { ownApp: boolean; platformOwner?: boolean }> {
  const ownApp = tenantId ? !!(await readOwnMetaApp(tenantId)) : false
  const info = { ...oauthProviderInfo(provider, ownApp ? ['META_APP_ID', 'META_APP_SECRET'] : []), ownApp }
  return tenantId === PLATFORM_TENANT_ID ? { ...info, platformOwner: true } : info
}

/** admin-{slug} on the same root and scheme as the platform callback host: https://admin-acme.jeffistores.in
 * in production, http://admin-acme.localhost:3000 when ADMIN_BASE_URL is http://localhost:3000. */
export function tenantAdminUrl(slug: string): string {
  const u = new URL(platformOAuthBaseUrl())
  return `${u.protocol}//admin-${slug}.${u.host.replace(/^admin\./, '')}`
}

/** Admin origins a tenant is really served on, preferred first. Jeffi Stores (the NIL id, kind 'flagship', slug
 * 'platform' that no host serves) is the platform panel; a store is its verified admin.<bought domain>, as the cert
 * portal opens, then admin-{slug}.<root>. Empty for an unknown tenant. */
export async function tenantAdminOrigins(tenantId: string): Promise<string[]> {
  if (tenantId === PLATFORM_TENANT_ID) return [platformAdminUrl()]
  const tenant = await getTenant(tenantId).catch(() => null)
  if (!tenant?.slug) return []
  if (tenant.kind === 'flagship') return [platformAdminUrl()]
  const own = String(tenant.custom_domain ?? '').split(',').map(d => d.trim().toLowerCase()).filter(isCustomAdminHost)
  return [...own.map(d => `https://${d}`), tenantAdminUrl(tenant.slug)]
}

/** Where a callback sends the admin back. Callbacks land on the platform host with no tenant in context, so this goes
 * by the verified state's tenantId, never the request: the state's returnBase (the host the connect started on) when
 * that tenant is served there, else its preferred admin. A tampered returnBase never leaves the tenant's own hosts. */
export async function tenantAdminBase(state: AdminOAuthState | null): Promise<string> {
  const origins = state?.tenantId ? await tenantAdminOrigins(state.tenantId) : []
  if (!origins.length) return currentAdminBaseUrl()
  return safeReturnBase(state?.returnBase, origins) ?? origins[0]
}

/** returnBase for a connect's state: the store admin host the request came in on (admin-{slug}.<root>, or
 * admin.<bought domain>; their session cookie is host-only), else the current admin's base. */
export async function adminReturnBase(request: Pick<NextRequest, 'headers' | 'nextUrl'>): Promise<string> {
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim().toLowerCase()
  if (!isTenantAdminHost(host)) return currentAdminBaseUrlAsync()
  return `${/(^|\.)localhost(:\d+)?$/.test(host) ? request.nextUrl.protocol : 'https:'}//${host}`
}

export function errorParam(e: unknown, fallback = 'exchange_failed'): string {
  const msg = (e as any)?.message || (typeof e === 'string' ? e : '') || fallback
  return encodeURIComponent(String(msg).slice(0, 120))
}
