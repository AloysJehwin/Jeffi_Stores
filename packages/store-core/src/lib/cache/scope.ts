import { resolveRequestTenant } from '@/lib/shared/db'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { cacheActive, getOrSet } from './index'
import { entryKey, scopeFor, storeTag, type CacheDomain } from './keys'

export interface StoreReadOptions {
  ttl: number
  swr?: number
  /** Which writes void the result. */
  domains: CacheDomain[]
  keep?: (value: any) => boolean
}

/**
 * Cache-aside for a read of the current store's database. `args` must hold everything the result
 * depends on besides the store; the loader may not read cookies, headers or the signed-in user.
 */
export async function cachedStoreRead<T>(
  namespace: string,
  args: unknown,
  opts: StoreReadOptions,
  load: () => Promise<T>
): Promise<T> {
  if (!cacheActive()) return load()
  const tenant = await resolveRequestTenant()
  // A store's own pod without its store: nothing may be cached for it (the query refuses too).
  if (!tenant && process.env.SERVICE_TENANT_SLUG) return load()
  const scope = scopeFor(tenant)
  const context = tenant ? { ...tenant } : null
  return getOrSet(entryKey(scope, namespace, args), opts.ttl, load, {
    swr: opts.swr,
    keep: opts.keep,
    tags: opts.domains.map(domain => storeTag(scope, domain)),
    // A refresh can outlive the request; without the context it would read the platform's database.
    background: context ? fn => runWithTenantContext(context, fn) : undefined,
  })
}
