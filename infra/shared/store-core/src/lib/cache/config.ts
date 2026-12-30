// Limits and switches of the shared cache. Design: infra/docs/plans/infra/CACHING.md.

/** Version of the key layout. Bump when the envelope or key shape changes. */
export const CACHE_PREFIX = 'jc:1'
export const INVALIDATE_CHANNEL = `${CACHE_PREFIX}:invalidate`

export const MAX_ENTRY_CHARS = 300_000
export const MAX_LIFETIME_S = 3600
export const TAG_TTL_S = 24 * 3600
export const TTL_JITTER = 0.1
export const L1_TTL_MS = 5_000
export const L1_MAX_ENTRIES = 500
export const L1_MAX_CHARS = 4_000_000
export const REDIS_COMMAND_TIMEOUT_MS = 200
export const LOG_EVERY_MS = 60_000
export const RETRY_MAX_MS = 30_000

type Env = Record<string, string | undefined>

/** CACHE_DISABLED=1 is the kill switch: every read goes to the database. Invalidation still runs. */
export function cacheDisabled(env: Env = process.env): boolean {
  return env.CACHE_DISABLED === '1'
}

/** No Redis URL means no way to tell other processes about writes, so nothing is cached. */
export function cacheRedisUrl(env: Env = process.env): string | null {
  return env.CACHE_REDIS_URL || env.REDIS_URL || env.UPSTASH_REDIS_URL || null
}

/** Entries are per release, so a deploy never reads another build's row shapes. */
export function cacheRelease(env: Env = process.env): string {
  return (env.NEXT_PUBLIC_GIT_SHA || 'dev').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 12) || 'dev'
}
