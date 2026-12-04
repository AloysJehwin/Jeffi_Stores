// The process's one cache. Must not import lib/shared/db: db.ts imports this to invalidate on writes.
import { cacheDisabled, cacheRedisUrl, cacheRelease } from './config'
import { createCache, type Cache, type GetOptions } from './core'
import { connectCacheRedis, connectCacheSubscriber } from './redis-client'

const holder = globalThis as unknown as { __jcCache?: Cache }

const cache: Cache = (holder.__jcCache ??= createCache({
  connect: () => {
    const url = cacheRedisUrl()
    return url ? connectCacheRedis(url) : null
  },
  subscriber: () => connectCacheSubscriber(cacheRedisUrl()!),
  disabled: () => cacheDisabled(),
  release: cacheRelease(),
}))

export function getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>, opts?: GetOptions): Promise<T> {
  return cache.getOrSet(key, ttlSeconds, loader, opts)
}

export function invalidateTags(tags: string[]): Promise<void> {
  return cache.invalidateTags(tags)
}

export function invalidateTag(tag: string): Promise<void> {
  return cache.invalidateTags([tag])
}

export function onInvalidate(handler: (tag: string) => void): () => void {
  return cache.onInvalidate(handler)
}

/** Start hearing other replicas' invalidations; call where a process fills its own cache. */
export function listenForInvalidations(): void {
  cache.listen()
}

export function cacheConfigured(): boolean {
  return !!cacheRedisUrl()
}

/** Whether reads go through the cache here; callers skip their cache-only work when not. */
export function cacheActive(): boolean {
  return cacheConfigured() && !cacheDisabled()
}

export * from './keys'
export type { GetOptions }
