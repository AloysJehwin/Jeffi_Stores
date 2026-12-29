import type { TenantContext } from '@/lib/tenancy/tenant-context'
import { controlPlanePool, RESERVED_LABELS, ROOT_DOMAIN } from './shared'
import { TENANT_HOST_PREFIXES } from './host-prefixes'
import { customHostApp, publicControllerHost } from '@/lib/tenancy/admin-host'

const APP_PREFIXED = new RegExp(`^(${TENANT_HOST_PREFIXES.join('|')})-(.+)$`)

// In-process cache: host -> { ctx, expires }. Short TTL so tenant/plan changes
// propagate quickly; a null ctx (platform host / unknown) is also cached to avoid
// hammering the DB for the flagship store's own traffic.
type CacheEntry = { ctx: TenantContext | null; expires: number }
const cache = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 60_000

// Concurrent misses share one control-plane read.
const inflight = new Map<string, Promise<TenantContext | null>>()

function once(key: string, load: () => Promise<TenantContext | null>): Promise<TenantContext | null> {
  let pending = inflight.get(key)
  if (!pending) {
    pending = load().finally(() => {
      if (inflight.get(key) === pending) inflight.delete(key)
    })
    inflight.set(key, pending)
  }
  return pending
}

/** Parse a Host header into a tenant slug, or null if it's a platform/app host. */
/**
 * Development hosts, which are never a tenant's custom domain.
 *
 * `.localhost` is reserved by RFC 6761 and can never resolve publicly, so exempting it cannot
 * weaken the production guard. Without this, dev subdomains — ecom.localhost, admin.localhost,
 * admin-{slug}.localhost — looked like custom domains, resolved to no tenant, and the
 * fail-closed branch in middleware returned 404 before the host could be dispatched.
 */
function isLocalHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]'
  )
}

export function slugFromHost(hostname: string): { slug: string | null; isCustomDomain: boolean } {
  const host = hostname.toLowerCase().split(':')[0].trim()
  // Local dev: treat `*.localhost` as an alternate platform root so {slug}.localhost,
  // admin-{slug}.localhost, {slug}.business.localhost resolve exactly like the prod subdomains.
  // `localhost` itself is the apex (platform). Never reachable in prod (RFC 6761).
  const root = host === 'localhost' || host.endsWith('.localhost') ? 'localhost' : ROOT_DOMAIN
  // Custom domain: not under the platform root at all.
  if (!host.endsWith('.' + root) && host !== root) {
    // Could be a tenant's own domain — resolve by custom_domain lookup.
    if (host && !isLocalHost(host)) {
      return { slug: null, isCustomDomain: true }
    }
    return { slug: null, isCustomDomain: false }
  }
  if (host === root) return { slug: null, isCustomDomain: false } // apex = platform
  // The controller's own public host (CONTROLLER_PUBLIC_URL) is the platform's even when it looks like a store's
  // (the test store's controller-teststore.<root>).
  const ctl = publicControllerHost()
  if (ctl && host === ctl) return { slug: null, isCustomDomain: false }
  const label = host.slice(0, host.length - root.length - 1) // strip ".<root>"
  // App subdomains like admin-{tenant} / invoice-{tenant}, plus {tenant}.business.
  const businessScoped = label.match(/^(.+)\.business$/)
  const appPrefixed = label.match(APP_PREFIXED)
  const bare = businessScoped ? businessScoped[1] : appPrefixed ? appPrefixed[2] : label
  // Reserved single-label app hosts (admin. / business. / forms. etc.) = platform, not tenant.
  if (RESERVED_LABELS.has(bare)) return { slug: null, isCustomDomain: false }
  // A multi-level label (e.g. "a.b") isn't a valid single tenant slug.
  if (bare.includes('.')) return { slug: null, isCustomDomain: false }
  return { slug: bare, isCustomDomain: false }
}

export type HostApp = 'admin' | 'invoice' | 'quotation' | 'purchaseorder' | 'forms' | 'business' | 'vault'

const APP_PREFIXES: HostApp[] = ['admin', 'invoice', 'quotation', 'purchaseorder', 'forms', 'business', 'vault']

/** Which app surface a host addresses: `admin.` (platform) and `admin-{slug}.` (tenant) both → 'admin'. */
export function appFromHost(hostname: string): HostApp | null {
  const host = hostname.toLowerCase().split(':')[0].trim()
  // Local dev: `*.localhost` is an alternate root (see slugFromHost).
  const root = host === 'localhost' || host.endsWith('.localhost') ? 'localhost' : ROOT_DOMAIN
  const underRoot = host.endsWith('.' + root)
  // A customer's own domain is their storefront, except <app>.<a domain bought through the platform>.
  if (!underRoot) return customHostApp(host)
  const label = host.slice(0, host.length - root.length - 1)
  const parts = label.split('.')
  if (parts.length === 2 && parts[1] === 'business') return 'business'
  const first = parts[0]
  for (const p of APP_PREFIXES) {
    if (first === p || first.startsWith(p + '-')) return p
  }
  return null
}

export { formsHostForSlug, formsHostForHost } from '@/lib/tenancy/forms-host'

// Carried only when set: an absent field reads India.
function regionOf(r: { country?: string | null; currency?: string | null; time_zone?: string | null }): Pick<TenantContext, 'country' | 'currency' | 'timeZone'> {
  return {
    ...(r.country ? { country: r.country } : {}),
    ...(r.currency ? { currency: r.currency } : {}),
    ...(r.time_zone ? { timeZone: r.time_zone } : {}),
  }
}

async function lookupTenant(where: 'slug' | 'custom_domain', value: string): Promise<TenantContext | null> {
  const pool = controlPlanePool()
  // Jeffi Stores (kind 'flagship') is a tenant row but never a store context: platform hosts resolve to no tenant.
  // A custom domain resolves only once verified (DNS proven, certificate issued); a Showcase's is never the store's.
  const whereClause =
    where === 'custom_domain'
      ? `t.id = (SELECT tenant_id FROM tenant_custom_domains WHERE domain = $1 AND status = 'verified' AND showcase_site_id IS NULL)`
      : `t.${where} = $1`
  const res = await pool.query(
    `SELECT t.id, t.slug, t.display_name, t.status, t.instance_state, t.country, t.currency, t.time_zone, p.slug AS plan,
            i.rds_endpoint, i.rds_db, i.rds_port, i.rds_user, i.db_secret_ref, i.iam_auth, i.s3_bucket, i.region
     FROM tenants t
     LEFT JOIN plans p ON p.id = t.plan_id
     LEFT JOIN tenant_infra i ON i.tenant_id = t.id
     WHERE ${whereClause} AND t.kind = 'store'
     LIMIT 1`,
    [value]
  )
  const r = res.rows[0]
  if (!r) return null
  if (r.status !== 'active') return null // suspended/provisioning/terminated → treated as no-serve
  if (r.instance_state === 'migrating') return null // its database is moving (compute change); writes must wait
  if (r.instance_state === 'paused') return null // its wallet stayed below zero; its servers are stopped
  return {
    tenantId: r.id,
    slug: r.slug,
    displayName: r.display_name ?? null,
    plan: r.plan ?? null,
    ...regionOf(r),
    infra: r.rds_endpoint
      ? {
          rdsEndpoint: r.rds_endpoint,
          rdsDb: r.rds_db || 'jeffi_stores',
          rdsPort: r.rds_port || 5432,
          rdsUser: r.rds_user ?? null,
          dbSecretRef: r.db_secret_ref ?? null,
          iamAuth: r.iam_auth !== false,
          s3Bucket: r.s3_bucket ?? null,
          region: r.region || 'us-east-1',
        }
      : null,
  }
}

/** Resolve a Host header to a TenantContext, or null for platform/unknown hosts. */
export async function resolveTenantFromHost(hostname: string): Promise<TenantContext | null> {
  const key = hostname.toLowerCase().split(':')[0]
  const cached = cache.get(key)
  const now = Date.now()
  if (cached && cached.expires > now) return cached.ctx

  let ctx: TenantContext | null = null
  const { slug, isCustomDomain } = slugFromHost(key)
  try {
    if (slug) {
      ctx = await once(`host:${key}`, () => lookupTenant('slug', slug))
    } else if (isCustomDomain) {
      ctx = await once(`host:${key}`, () => lookupTenant('custom_domain', key))
    }
  } catch (err) {
    // Fail closed on tenant hosts: returning null here would serve the platform DB.
    if (slug || isCustomDomain) throw err
    ctx = null
  }
  cache.set(key, { ctx, expires: now + CACHE_TTL_MS })
  return ctx
}

/** Test/ops hook: drop the resolver cache (e.g. after a tenant status change). */
export function clearTenantCache(): void {
  cache.clear()
  inflight.clear()
}

/**
 * Resolve a full TenantContext (incl. infra) from a tenant slug. Used by the DB layer
 * to establish per-request tenant context from the x-tenant-slug header middleware sets
 * (Edge middleware's AsyncLocalStorage does NOT propagate to Node handlers, so the pool
 * selector must re-resolve inside the request). Cached like resolveTenantFromHost, but a
 * control-plane error throws and is never cached: a cached null sent the store's queries to the flagship DB.
 */
export async function lookupTenantContextBySlug(slug: string): Promise<TenantContext | null> {
  const key = `slug:${slug}`
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && cached.expires > now) return cached.ctx
  const ctx = await once(key, () => lookupTenant('slug', slug))
  cache.set(key, { ctx, expires: now + CACHE_TTL_MS })
  return ctx
}

// Resolve a full TenantContext by tenant id, for background workers (import worker) that
// enumerate control-plane jobs then re-enter each tenant's context. Not cached — the worker
// runs each job once and must see current infra. Active tenants only, like lookupTenant.
export async function lookupTenantContextById(tenantId: string): Promise<TenantContext | null> {
  const pool = controlPlanePool()
  const res = await pool.query(
    `SELECT t.id, t.slug, t.display_name, t.status, t.instance_state, t.country, t.currency, t.time_zone, p.slug AS plan,
            i.rds_endpoint, i.rds_db, i.rds_port, i.rds_user, i.db_secret_ref, i.iam_auth, i.s3_bucket, i.region
     FROM tenants t
     LEFT JOIN plans p ON p.id = t.plan_id
     LEFT JOIN tenant_infra i ON i.tenant_id = t.id
     WHERE t.id = $1 AND t.kind = 'store' LIMIT 1`,
    [tenantId]
  )
  const r = res.rows[0]
  if (!r || r.status !== 'active' || r.instance_state === 'migrating' || r.instance_state === 'paused' || !r.rds_endpoint) return null
  return {
    tenantId: r.id,
    slug: r.slug,
    displayName: r.display_name ?? null,
    plan: r.plan ?? null,
    ...regionOf(r),
    infra: {
      rdsEndpoint: r.rds_endpoint,
      rdsDb: r.rds_db || 'jeffi_stores',
      rdsPort: r.rds_port || 5432,
      rdsUser: r.rds_user ?? null,
      dbSecretRef: r.db_secret_ref ?? null,
      iamAuth: r.iam_auth !== false,
      s3Bucket: r.s3_bucket ?? null,
      region: r.region || 'us-east-1',
    },
  }
}
