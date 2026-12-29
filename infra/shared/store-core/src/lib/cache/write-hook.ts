// Which cached domains a SQL statement writes. db.ts calls this for every write, so a new writer
// of these tables invalidates without having to know about the cache. The same tables feed live refresh.
import { noteLiveWrites } from '@/lib/live/feed'
import { BEGINS, ENDS, ROLLBACK, writtenTables } from '@/lib/live/tables'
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


export function writtenDomains(sql: string, params?: unknown[]): CacheDomain[] {
  const domains = new Set<CacheDomain>()
  for (const table of writtenTables(sql, params)) {
    if (Object.prototype.hasOwnProperty.call(TABLE_DOMAINS, table)) domains.add(TABLE_DOMAINS[table])
  }
  return [...domains]
}

export async function invalidateStoreWrites(tenant: Tenant, domains: CacheDomain[]): Promise<void> {
  if (domains.length) await invalidateTags(writeTags(scopeFor(tenant), domains))
}

/** Wraps a checked-out client until its release, so its writes invalidate and announce once committed. */
export function trackWrites(client: PooledClient, tenant: Tenant): void {
  const cache = cacheConfigured()
  const owned = Object.prototype.hasOwnProperty.call(client, 'query')
  const query = client.query
  const release = client.release
  const written = new Set<CacheDomain>()
  const tables = new Set<string>()
  let inTransaction = false

  const flush = async () => {
    const domains = [...written]
    written.clear()
    noteLiveWrites(tenant, tables)
    tables.clear()
    if (cache) await invalidateStoreWrites(tenant, domains)
  }

  client.query = (...args: any[]) => {
    const first = args[0]
    const text: string = typeof first === 'string' ? first : (first?.text ?? '')
    const params = Array.isArray(args[1]) ? args[1] : first?.values
    // A statement that then fails only invalidates more than needed.
    if (cache) for (const domain of writtenDomains(text, params)) written.add(domain)
    for (const table of writtenTables(text, params)) tables.add(table)
    const result = query.apply(client, args)
    if (typeof result?.then !== 'function') return result
    return result.then(async (value: unknown) => {
      if (BEGINS.test(text)) inTransaction = true
      else if (ENDS.test(text)) {
        inTransaction = false
        // A rolled-back transaction changed nothing anyone can see.
        if (ROLLBACK.test(text)) tables.clear()
      }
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
