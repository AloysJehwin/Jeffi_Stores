// The cache's own connections. The shared client (lib/shared/redis) gives up after three retries
// and queues commands while offline; a cache must reconnect for ever and fail fast instead.
import { REDIS_COMMAND_TIMEOUT_MS } from './config'
import type { CacheRedis, CacheSubscriber } from './core'

const BASE = { connectTimeout: 2000, retryStrategy: (times: number) => Math.min(times * 200, 5000) }

function open(url: string, options: Record<string, unknown>) {
  // require() so the client bundle's ioredis stub alias keeps working.
  const RedisModule = require('ioredis') // noqa
  const Redis = RedisModule.default || RedisModule
  const redis = new Redis(url, { ...BASE, ...options })
  // An idle cache connection must not keep a script alive.
  redis.on('connect', () => redis.stream?.unref?.())
  return redis
}

export function connectCacheRedis(url: string): CacheRedis {
  return open(url, { enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: REDIS_COMMAND_TIMEOUT_MS })
}

export function connectCacheSubscriber(url: string): CacheSubscriber {
  return open(url, { maxRetriesPerRequest: null })
}
