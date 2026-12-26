// Reads the store's region from site_settings, cached per tenant for 30 s like the store's languages (i18n/store-locales).
import { queryMany } from '@/lib/shared/db'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'
import { INDIA_REGION, REGION_KEYS, parseStoreRegion, type StoreRegion } from './store-region'

const TTL_MS = 30_000
const cache = new Map<string, { value: StoreRegion; expiresAt: number }>()

async function cacheKey(): Promise<string> {
  const tenant = getCurrentTenant()
  if (tenant) return tenant.tenantId
  try {
    const { headers } = await import('next/headers')
    const slug = (await headers()).get('x-tenant-slug')
    return slug ? `slug:${slug}` : 'platform'
  } catch {
    return 'platform'
  }
}

export async function getStoreRegion(): Promise<StoreRegion> {
  const key = await cacheKey()
  const hit = cache.get(key)
  if (hit && Date.now() < hit.expiresAt) return hit.value
  try {
    const rows = await queryMany<{ key: string; value: string | null }>(
      `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
      [Object.values(REGION_KEYS)],
    )
    const value = parseStoreRegion(Object.fromEntries(rows.map(r => [r.key, r.value])))
    cache.set(key, { value, expiresAt: Date.now() + TTL_MS })
    return value
  } catch {
    // A failed read keeps the last region known here, so an order abroad is not saved in rupees; India when none is.
    // Not cached: the next request tries again.
    return hit?.value ?? INDIA_REGION
  }
}

export function invalidateStoreRegionCache(): void {
  cache.clear()
}
