/**
 * Brand identity and mail senders, resolved from configuration rather than hardcoded.
 *
 * The store name and sender address were written literally in ~70 files ("Jeffi Stores",
 * `"Jeffi Store's" <${SES_FROM_EMAIL}>`), which is wrong twice over: the platform's own name
 * cannot be changed without a code edit, and a tenant store sends mail signed with the
 * platform's name from the platform's address.
 *
 * `getCurrentTenant()` returns the tenant for the request when one is in scope (middleware sets
 * it per host), so these helpers give the tenant's identity on a tenant host and the platform's
 * everywhere else, without callers having to know which they are in.
 */

import { countryInfo, currencySymbol, INDIA_REGION, type StoreRegion } from '@jeffi/i18n'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'

const PLATFORM_DOMAIN = process.env.PLATFORM_DOMAIN || 'jeffistores.in'

/** The platform's own name. Configurable so a rebrand is not a code change. */
export function platformBrandName(): string {
  return process.env.PLATFORM_BRAND_NAME || 'Jeffi Stores'
}

/** Administrative mailbox — notifications for the operator, never a personal address. */
export function platformAdminEmail(): string {
  return process.env.ADMIN_EMAIL || `admin@${PLATFORM_DOMAIN}`
}

/** Sending address for a tenant's own customer mail. Domain identity covers every address. */
export function tenantNoReplyAddress(slug: string): string {
  return `noreply-${slug}@${PLATFORM_DOMAIN}`
}

export function tenantCampaignAddress(slug: string): string {
  return `campaigns-${slug}@${PLATFORM_DOMAIN}`
}

/**
 * Display name for whichever store the current request belongs to: the tenant's own name on a
 * tenant host, the platform's otherwise.
 */
export function currentBrandName(): string {
  const t = getCurrentTenant()
  if (t?.displayName?.trim()) return t.displayName.trim()
  return t?.slug ? `${t.slug} Store` : platformBrandName()
}

/**
 * Admin URL for whichever store the current request belongs to. A tenant's mail linked to
 * admin.jeffistores.in — the platform's own panel, which their certificate cannot open.
 */
export function currentAdminBaseUrl(): string {
  const t = getCurrentTenant()
  if (t?.slug) return `https://admin-${t.slug}.${PLATFORM_DOMAIN}`
  return platformAdminUrl()
}

/** The platform admin panel's origin. Locally ADMIN_BASE_URL is the OAuth host (http://localhost:3000), while
 * the panel itself lives on admin.localhost, as it lives on admin.<root> in production. */
export function platformAdminUrl(): string {
  const base = (process.env.ADMIN_BASE_URL || `https://admin.${PLATFORM_DOMAIN}`).replace(/\/admin\/?$/, '').replace(/\/$/, '')
  const u = new URL(base)
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') u.hostname = 'admin.localhost'
  return u.origin
}

// Fixed central host for OAuth redirect URIs — one URL registered in Google covers every tenant
// (the signed `state` carries the tenantId). Never the per-tenant admin subdomain.
export function platformOAuthBaseUrl(): string {
  const base = process.env.ADMIN_BASE_URL || `https://admin.${PLATFORM_DOMAIN}`
  return base.replace(/\/admin\/?$/, '').replace(/\/$/, '')
}

/** Storefront URL for the current store. */
export function currentStoreUrl(): string {
  const t = getCurrentTenant()
  if (t?.slug) return `https://${t.slug}.${PLATFORM_DOMAIN}`
  return process.env.APP_URL || `https://${PLATFORM_DOMAIN}`
}

/**
 * Storefront base URL, resolved even before the first DB query (via the x-tenant-slug header) —
 * the one to prefer in mail/notification builders, which run before any tenant-scoped query and
 * would otherwise capture the platform host. Falls back to the platform APP_URL off-tenant.
 */
export async function storeBaseUrlAsync(): Promise<string> {
  const t = await resolveCurrentTenant()
  if (t?.slug) return `https://${t.slug}.${PLATFORM_DOMAIN}`
  return process.env.APP_URL || `https://${PLATFORM_DOMAIN}`
}

/** Plans whose tenants get their own `{slug}.business.` host (provisioning/steps.ts tenantHostnames). */
const BUSINESS_HOST_PLANS = ['pro', 'enterprise']

/**
 * Business-portal base URL for the current store, for links in mail to business customers. Paths
 * appended to it carry no /business prefix (`/account/orders/<id>`, `/products/<slug>`):
 * - platform: the business host (or localhost/business in dev), from businessBaseUrl();
 * - a Pro/Enterprise tenant: its own `{slug}.business.` host, which serves the portal at the root;
 * - any other tenant: its storefront plus /business, where the portal lives on that host.
 */
export async function businessBaseUrlAsync(): Promise<string> {
  const t = await resolveCurrentTenant()
  if (!t?.slug) {
    const { businessBaseUrl } = await import('@/lib/shared/business-path')
    return businessBaseUrl()
  }
  if (t.plan && BUSINESS_HOST_PLANS.includes(t.plan)) return `https://${t.slug}.business.${PLATFORM_DOMAIN}`
  return `https://${t.slug}.${PLATFORM_DOMAIN}/business`
}

/**
 * Admin base URL, resolved even before the first DB query (via the x-tenant-slug header). Prefer
 * this over currentAdminBaseUrl() on any path that has not queried yet — notably the OAuth
 * callbacks, which run before auth and return to the fixed platform host with an empty ALS, so
 * the sync reader would otherwise send a tenant back to the platform admin.
 */
export async function currentAdminBaseUrlAsync(): Promise<string> {
  const t = await resolveCurrentTenant()
  if (t?.slug) return `https://admin-${t.slug}.${PLATFORM_DOMAIN}`
  return platformAdminUrl()
}

/**
 * `From` header for customer-facing mail.
 *
 * On a tenant host this is the tenant's name and its own noreply- address, so a buyer sees the
 * store they bought from rather than the platform they have never heard of. Falls back to the
 * platform sender off-tenant, or when a tenant somehow has no slug.
 */
export function customerMailFrom(): string {
  const t = getCurrentTenant()
  if (t?.slug) {
    // A bare slug ("acme") reads like a mistake in an inbox, so fall back to "{slug} Store".
    const name = t.displayName?.trim() || `${t.slug} Store`
    return `"${name}" <${tenantNoReplyAddress(t.slug)}>`
  }
  return `"${platformBrandName()}" <${process.env.SES_FROM_EMAIL || `noreply@${PLATFORM_DOMAIN}`}>`
}

/**
 * Async form of the sender, and the one to prefer. currentBrandName/customerMailFrom read the
 * tenant from AsyncLocalStorage, which db.ts establishes lazily on the first query — so on a
 * path that has not queried yet they silently return the platform's name and noreply address.
 * This falls back to the x-tenant-slug header middleware sets, the same fix identityDefaults
 * needed.
 */
export async function resolveCurrentTenant(): Promise<{
  slug: string
  displayName: string | null
  plan: string | null
} | null> {
  const t = getCurrentTenant()
  if (t?.slug) return { slug: t.slug, displayName: t.displayName ?? null, plan: t.plan ?? null }
  try {
    const { headers } = await import('next/headers')
    const slug = (await headers()).get('x-tenant-slug')
    if (!slug) return null
    const { lookupTenantContextBySlug } = await import('@/lib/tenant-registry')
    const ctx = await lookupTenantContextBySlug(slug)
    return ctx
      ? { slug: ctx.slug, displayName: ctx.displayName ?? null, plan: ctx.plan ?? null }
      : { slug, displayName: null, plan: null }
  } catch {
    return null
  }
}

/** `From` for customer mail, resolved even when the ALS context is not yet established. */
export async function customerMailFromAsync(): Promise<string> {
  const t = await resolveCurrentTenant()
  if (t?.slug) {
    const name = t.displayName?.trim() || `${t.slug} Store`
    return `"${name}" <${tenantNoReplyAddress(t.slug)}>`
  }
  return `"${platformBrandName()}" <${process.env.SES_FROM_EMAIL || `noreply@${PLATFORM_DOMAIN}`}>`
}

/** Store name for mail bodies, resolved the same way. */
export async function currentBrandNameAsync(): Promise<string> {
  const t = await resolveCurrentTenant()
  if (t?.displayName?.trim()) return t.displayName.trim()
  return t?.slug ? `${t.slug} Store` : platformBrandName()
}

/**
 * `From` for marketing/campaign mail, resolved even before the first query. On a tenant host this
 * is the tenant's name and its own campaigns- address; off-tenant it is the platform's promo
 * sender. Keeps campaign mail from a tenant signed as that tenant, not the platform.
 */
export async function campaignMailFromAsync(): Promise<string> {
  const t = await resolveCurrentTenant()
  if (t?.slug) {
    const name = t.displayName?.trim() || `${t.slug} Store`
    return `"${name}" <${tenantCampaignAddress(t.slug)}>`
  }
  const addr = process.env.SES_PROMO_FROM_EMAIL || process.env.SES_FROM_EMAIL || `noreply@${PLATFORM_DOMAIN}`
  return `"${platformBrandName()}" <${addr}>`
}

/**
 * Contact line for a mail footer. A tenant's customers were shown the platform's phone and
 * mailbox; a tenant that has set neither gets an empty line rather than someone else's, which
 * is the same choice identityDefaults makes.
 */
export async function storeContactLine(): Promise<string> {
  try {
    const { getStoreIdentity } = await import('@/lib/catalog/site-controls')
    const id = await getStoreIdentity()
    // Email only: shoppers are never shown the store's phone number.
    return id.email?.trim() || ''
  } catch {
    return ''
  }
}

/** The store's email accent colour, applied to outgoing mail (see applyMailTheme). */
export async function storeMailTheme(): Promise<{ accent: string }> {
  try {
    const { getStoreIdentity } = await import('@/lib/catalog/site-controls')
    const id = await getStoreIdentity()
    return { accent: id.emailAccent ?? '' }
  } catch {
    return { accent: '' }
  }
}

/**
 * Physical address for a mail footer. A tenant's customers were shown the platform's Raipur
 * address baked into the template; a tenant that has set none gets an empty string rather than
 * the platform's, the same choice storeContactLine makes.
 */
export async function storeAddressLine(): Promise<string> {
  try {
    const { queryMany } = await import('@/lib/shared/db')
    const rows = await queryMany<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'business_address'`)
    return rows[0]?.value?.trim() || ''
  } catch {
    return ''
  }
}

/** The store's own GSTIN (site_settings business_gstin); empty when none is saved, never another store's. */
export async function storeGstin(): Promise<string> {
  try {
    const { queryMany } = await import('@/lib/shared/db')
    const rows = await queryMany<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'business_gstin'`)
    return rows[0]?.value?.trim() || ''
  } catch {
    return ''
  }
}

/**
 * The current store's own city/state (site_settings business_city/business_state), for
 * consignee/return-address DEFAULTS that previously fell back to the flagship's Raipur/Chhattisgarh.
 * Empty strings when unset — never another store's location.
 */
export async function storeOrigin(): Promise<{ city: string; state: string }> {
  try {
    const { queryMany } = await import('@/lib/shared/db')
    const rows = await queryMany<{ key: string; value: string }>(
      `SELECT key, value FROM site_settings WHERE key IN ('business_city', 'business_state')`
    )
    const m = Object.fromEntries((rows || []).map(r => [r.key, (r.value || '').trim()]))
    return { city: m.business_city || '', state: m.business_state || '' }
  } catch {
    return { city: '', state: '' }
  }
}

/**
 * A one-line store descriptor for AI system prompts. Replaces the hardcoded
 * "Jeffi Stores, an Indian hardware & tools store" that leaked the flagship's niche into
 * every tenant's AI output. Uses the tenant's own name and, when set, its onboarding
 * tagline/about as the niche. There is no niche field — metaTagline/aboutCopy are the
 * tenant's self-description and are tenantScoped-guarded (empty until the owner sets them).
 * Degrades to a neutral "an online store" when nothing resolves, so no context (cron, empty
 * tenant) ever falls back to the flagship pitch.
 */
export async function storeDescriptorForPrompt(): Promise<string> {
  const brand = await currentBrandNameAsync()
  try {
    const { getStorefrontContent } = await import('@/lib/catalog/site-controls')
    const c = await getStorefrontContent()
    const tagline = c.metaTagline?.trim()
    const about = c.aboutCopy?.trim()
    if (tagline) {
      const suffix = about ? ` ${about.slice(0, 240)}` : ''
      return `${brand} — ${tagline}.${suffix}`.trim()
    }
    if (about) return `${brand}, an online store. ${about.slice(0, 240)}`.trim()
  } catch {
    // fall through to the neutral descriptor
  }
  return `${brand}, an online store`
}

/** Where the store sells, for AI prompts. Prompts keep India's own wording word for word and name any other country. */
export interface PromptLocale {
  isIndia: boolean
  /** The country's English name: "India", "Germany". */
  country: string
  /** The store's currency code and sign: "INR" and "₹", "EUR" and "€". */
  currency: string
  sign: string
  timeZone: string
  /** The English its copy is written in: "Indian English", "British English", else plain "English". */
  english: string
}

const ENGLISH: Record<string, string> = {
  IN: 'Indian English', GB: 'British English', IE: 'British English', US: 'American English',
  AU: 'Australian English', CA: 'Canadian English', NZ: 'New Zealand English',
}

/** The prompt locale of a region, for callers that already hold it. */
export function promptLocale(region: Pick<StoreRegion, 'country' | 'currency' | 'timeZone' | 'isIndia'>): PromptLocale {
  return {
    isIndia: region.isIndia,
    country: countryInfo(region.country)?.english ?? region.country,
    currency: region.currency,
    sign: currencySymbol(region.currency),
    timeZone: region.timeZone,
    english: ENGLISH[region.country] ?? 'English',
  }
}

/** The store's prompt locale; India's when the region can't be read (no tenant in scope). */
export async function storeLocaleForPrompt(): Promise<PromptLocale> {
  try {
    const { getStoreRegion } = await import('@/lib/region/store-region-server')
    return promptLocale(await getStoreRegion())
  } catch {
    return promptLocale(INDIA_REGION)
  }
}

/** `From` for operator-facing mail (admin alerts). Always the platform, never a tenant. */
export function adminMailFrom(): string {
  const addr = process.env.SES_ADMIN_FROM_EMAIL || process.env.SES_FROM_EMAIL || `noreply@${PLATFORM_DOMAIN}`
  return `"${platformBrandName()}" <${addr}>`
}

/**
 * The store's own name and web address for customer-facing output (SMS, WhatsApp, PDFs).
 * Prefers the store's configured identity, so a tenant that set a business name gets it.
 * Imported lazily to keep this module free of a site-controls → db import cycle.
 */
export async function storeSignature(): Promise<{ name: string; web: string }> {
  try {
    const { getStoreIdentity } = await import('@/lib/catalog/site-controls')
    const id = await getStoreIdentity()
    return {
      name: id.name?.trim() || currentBrandName(),
      web: id.web?.trim() || PLATFORM_DOMAIN,
    }
  } catch {
    return { name: currentBrandName(), web: PLATFORM_DOMAIN }
  }
}
