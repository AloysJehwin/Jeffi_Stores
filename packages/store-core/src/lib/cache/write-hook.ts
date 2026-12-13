// Which cached domains a SQL statement writes. db.ts calls this for every write, so a new writer
// of these tables invalidates without having to know about the cache.
import { cacheConfigured, invalidateTags } from './index'
import { scopeFor, writeTags, type CacheDomain } from './keys'

type Tenant = { tenantId: string } | null
type PooledClient = { query: (...args: any[]) => any; release: (...args: any[]) => any }

export const TABLE_DOMAINS: Record<string, CacheDomain> = {
  products: 'catalog',
  product_variants: 'catalog',
  product_sub_variants: 'catalog',
  product_images: 'catalog',
  variant_images: 'catalog',
  product_units: 'catalog',
  product_media: 'catalog',
  product_faqs: 'catalog',
  product_addons: 'catalog',
  product_addon_targets: 'catalog',
  categories: 'catalog',
  brands: 'catalog',
  product_offers: 'catalog',
  product_offer_items: 'catalog',
  site_settings: 'settings',
  site_pages: 'site',
  site_theme: 'site',
  homepage_sections: 'site',
  hero_slides: 'site',
}

const MAYBE_WRITE = /insert|update|delete|truncate|merge/i
const WRITE =
  /\b(?:insert\s+into|update(?:\s+only)?|delete\s+from(?:\s+only)?|truncate(?:\s+table)?(?:\s+only)?|merge\s+into)\s+(?:"?public"?\.)?"?([a-z_]+)"?/gi

// Job bookkeeping kept in site_settings; no page shows it.
const isJobRecord = (params?: unknown[]) => typeof params?.[0] === 'string' && params[0].startsWith('cron_')

export function writtenDomains(sql: string, params?: unknown[]): CacheDomain[] {
  if (!MAYBE_WRITE.test(sql)) return []
  const domains = new Set<CacheDomain>()
  for (const match of sql.matchAll(WRITE)) {
    const table = match[1].toLowerCase()
    if (!Object.prototype.hasOwnProperty.call(TABLE_DOMAINS, table)) continue
    if (table === 'site_settings' && isJobRecord(params)) continue
    domains.add(TABLE_DOMAINS[table])
  }
  return [...domains]
}

const BEGINS = /^\s*(?:begin|start\s+transaction)\b/i
const ENDS = /^\s*(?:commit|end|rollback(?!\s+to))\b/i

export async function invalidateStoreWrites(tenant: Tenant, domains: CacheDomain[]): Promise<void> {
  if (domains.length) await invalidateTags(writeTags(scopeFor(tenant), domains))
}

/** Wraps a checked-out client until its release, so its writes invalidate once committed. */
export function trackWrites(client: PooledClient, tenant: Tenant): void {
  if (!cacheConfigured()) return
  const owned = Object.prototype.hasOwnProperty.call(client, 'query')
  const query = client.query
  const release = client.release
  const written = new Set<CacheDomain>()
  let inTransaction = false

  const flush = async () => {
    const domains = [...written]
    written.clear()
    await invalidateStoreWrites(tenant, domains)
  }

  client.query = (...args: any[]) => {
    const first = args[0]
    const text: string = typeof first === 'string' ? first : (first?.text ?? '')
    // A statement that then fails only invalidates more than needed.
    for (const domain of writtenDomains(text, Array.isArray(args[1]) ? args[1] : first?.values)) written.add(domain)
    const result = query.apply(client, args)
    if (typeof result?.then !== 'function') return result
    return result.then(async (value: unknown) => {
      if (BEGINS.test(text)) inTransaction = true
      else if (ENDS.test(text)) inTransaction = false
      if (!inTransaction) await flush()
      return value
    })
  }
  client.release = (...args: any[]) => {
    if (owned) client.query = query
    else delete (client as { query?: unknown }).query
    client.release = release
    void flush()
    return release.apply(client, args)
  }
}
