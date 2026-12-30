import { randomBytes } from 'crypto'
import {
  CACHE_PREFIX, INVALIDATE_CHANNEL, L1_MAX_CHARS, L1_MAX_ENTRIES, L1_TTL_MS, LOG_EVERY_MS, MAX_ENTRY_CHARS,
  MAX_LIFETIME_S, RETRY_MAX_MS, TAG_TTL_S, TTL_JITTER,
} from './config'
import { Lru } from './lru'
import { decode, encode } from './serialize'

export interface CacheRedis {
  status: string
  mget(...keys: string[]): Promise<(string | null)[]>
  set(key: string, value: string, ...args: (string | number)[]): Promise<unknown>
  del(key: string): Promise<unknown>
  publish(channel: string, message: string): Promise<unknown>
  on(event: string, listener: (...args: any[]) => void): unknown
}

export interface CacheSubscriber {
  status: string
  subscribe(channel: string): Promise<unknown>
  on(event: string, listener: (...args: any[]) => void): unknown
}

export interface CacheDeps {
  /** Null when no Redis is configured. Called once, on first use. */
  connect: () => CacheRedis | null
  /** A second connection for invalidations, opened only by a process that reads or holds caches. */
  subscriber: () => CacheSubscriber
  disabled: () => boolean
  release: string
  now?: () => number
  random?: () => number
  log?: (message: string, err?: unknown) => void
}

export interface GetOptions {
  /** Seconds past the TTL during which the old value is served while one load refreshes it. */
  swr?: number
  tags?: string[]
  /** Also keep it a few seconds in this process (default true). */
  local?: boolean
  /** Return false to hand a value back without storing it (nulls are never stored). */
  keep?: (value: any) => boolean
  /** Runs the loader of a background refresh, so it keeps the caller's tenant context. */
  background?: <T>(load: () => Promise<T>) => Promise<T>
}

type Loaded = { payload: string } | { value: unknown }
type Entry = { t: string[]; f: number; s: number; payload: string }
type Call = {
  redis: CacheRedis
  key: string
  ttl: number
  opts: GetOptions
  tokens: string[]
  seqs: number[]
}

const tagKey = (tag: string) => `${CACHE_PREFIX}:t:${tag}`
const newToken = () => randomBytes(6).toString('base64url')

function parseEntry(raw: string): Entry | null {
  const cut = raw.indexOf('\n')
  if (cut < 0) return null
  try {
    const head = JSON.parse(raw.slice(0, cut))
    return Array.isArray(head.t) ? { t: head.t, f: head.f, s: head.s, payload: raw.slice(cut + 1) } : null
  } catch {
    return null
  }
}

export function createCache(deps: CacheDeps) {
  const now = deps.now ?? Date.now
  const random = deps.random ?? Math.random
  const instance = newToken()
  const local = new Lru(L1_MAX_ENTRIES, L1_MAX_CHARS, now)
  const flights = new Map<string, Promise<Loaded>>()
  const refreshing = new Set<string>()
  const handlers = new Set<(tag: string) => void>()
  const seq = new Map<string, number>()
  // Tags bumped here but not yet in Redis; reads of them skip the cache.
  const pending = new Map<string, number>()
  const logged = new Map<string, number>()
  let client: CacheRedis | null | undefined
  let subscriber: CacheSubscriber | null = null
  let subscribed = false
  let missed = false
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let retryDelay = 500
  let generation = 0

  function warn(message: string, err?: unknown) {
    const at = now()
    if (at - (logged.get(message) ?? -Infinity) < LOG_EVERY_MS) return
    logged.set(message, at)
    if (deps.log) deps.log(message, err)
    else console.warn(`[cache] ${message}`, err instanceof Error ? err.message : (err ?? ''))
  }

  function notify(tag: string) {
    for (const handler of handlers) {
      try {
        handler(tag)
      } catch (err) {
        warn('Invalidation listener failed', err)
      }
    }
  }

  function evictLocal(tags: string[]) {
    for (const tag of tags) {
      seq.set(tag, (seq.get(tag) ?? 0) + 1)
      local.deleteByTag(tag)
      notify(tag)
    }
  }

  async function subscribe() {
    try {
      await subscriber!.subscribe(INVALIDATE_CHANNEL)
      // Messages sent while disconnected are gone: drop everything held in this process.
      if (missed) {
        missed = false
        local.clear()
        notify('*')
      }
      subscribed = true
    } catch (err) {
      subscribed = false
      warn('Could not subscribe to invalidations', err)
    }
  }

  function onMessage(_channel: string, message: string) {
    try {
      const { tags, from } = JSON.parse(message)
      if (from !== instance && Array.isArray(tags)) evictLocal(tags.filter(t => typeof t === 'string'))
    } catch (err) {
      warn('Bad invalidation message', err)
    }
  }

  function connection(): CacheRedis | null {
    if (client !== undefined) return client
    try {
      client = deps.connect()
    } catch (err) {
      warn('Redis unavailable', err)
      client = null
    }
    client?.on('ready', () => void publishPending())
    client?.on('error', err => warn('Redis error', err))
    return client
  }

  function listen(): CacheRedis | null {
    const redis = connection()
    if (!redis || subscriber) return redis
    try {
      subscriber = deps.subscriber()
    } catch (err) {
      warn('Redis unavailable', err)
      return redis
    }
    subscriber.on('error', err => warn('Redis subscriber error', err))
    subscriber.on('message', onMessage)
    subscriber.on('close', () => {
      if (subscribed) missed = true
      subscribed = false
    })
    subscriber.on('ready', () => void subscribe())
    void subscribe()
    return redis
  }

  const subscriberReady = () => subscribed && subscriber?.status === 'ready'

  async function readState(redis: CacheRedis, key: string, tags: string[]) {
    const keys = [key, ...tags.map(tagKey)]
    let values = await redis.mget(...keys)
    if (values.slice(1).some(v => v === null)) {
      // Never bumped, or evicted: a new token, which also voids anything stored under the old one.
      await Promise.all(
        tags.map((tag, i) => (values[i + 1] === null ? redis.set(tagKey(tag), newToken(), 'EX', TAG_TTL_S, 'NX') : null))
      )
      values = await redis.mget(...keys)
      if (values.slice(1).some(v => v === null)) throw new Error('tag token missing')
    }
    return { raw: values[0], tokens: values.slice(1) as string[] }
  }

  function remember(call: Call, payload: string, ttlMs: number) {
    const tags = call.opts.tags ?? []
    if (call.opts.local === false || !subscriberReady()) return
    if (tags.some((tag, i) => (seq.get(tag) ?? 0) !== call.seqs[i])) return
    local.set(call.key, payload, Math.min(L1_TTL_MS, ttlMs), tags)
  }

  async function store(call: Call, payload: string) {
    const jitter = 1 + (random() * 2 - 1) * TTL_JITTER
    const fresh = Math.round(Math.min(call.ttl * jitter, MAX_LIFETIME_S) * 1000)
    const life = Math.min(fresh + (call.opts.swr ?? 0) * 1000, MAX_LIFETIME_S * 1000)
    const at = now()
    const header = JSON.stringify({ t: call.tokens, f: at + fresh, s: at + life })
    try {
      await call.redis.set(call.key, `${header}\n${payload}`, 'PX', life)
    } catch (err) {
      warn('Redis write failed', err)
    }
    remember(call, payload, fresh)
  }

  // One load per key and tag state in this process; everyone waiting gets the same result.
  function load(call: Call, loader: () => Promise<unknown>): Promise<Loaded> {
    const flightKey = `${call.key}|${call.tokens.join(',')}`
    let flight = flights.get(flightKey)
    if (!flight) {
      flight = (async (): Promise<Loaded> => {
        const value = await loader()
        let payload: string | null = null
        if (value !== undefined) {
          try {
            payload = encode(value)
          } catch (err) {
            warn('Value could not be cached', err)
          }
        }
        const keep = value !== null && (call.opts.keep?.(value) ?? true)
        if (keep && payload !== null && payload.length <= MAX_ENTRY_CHARS) await store(call, payload)
        // Gone or too big now: an older entry must not keep being served.
        else await call.redis.del(call.key).catch(() => {})
        return payload === null ? { value } : { payload }
      })().finally(() => flights.delete(flightKey))
      flights.set(flightKey, flight)
    }
    return flight
  }

  function refresh(call: Call, loader: () => Promise<unknown>) {
    if (refreshing.has(call.key)) return
    refreshing.add(call.key)
    const run = call.opts.background
    load(call, run ? () => run(loader) : loader)
      .catch(err => warn('Background refresh failed', err))
      .finally(() => refreshing.delete(call.key))
  }

  /** Cache-aside read. Any doubt about Redis or the tags means the loader runs. */
  async function getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>, opts: GetOptions = {}): Promise<T> {
    if (deps.disabled()) return loader()
    const redis = listen()
    if (!redis) return loader()
    if (redis.status !== 'ready') {
      warn('Redis not ready, reading from the database')
      return loader()
    }
    const tags = opts.tags ?? []
    if (tags.some(tag => pending.has(tag))) return loader()
    const fullKey = `${CACHE_PREFIX}:${deps.release}:e:${key}`
    if (opts.local !== false && subscriberReady()) {
      const hit = local.get(fullKey)
      if (hit !== undefined) return decode<T>(hit)
    }
    const seqs = tags.map(tag => seq.get(tag) ?? 0)
    let state: { raw: string | null; tokens: string[] }
    try {
      state = await readState(redis, fullKey, tags)
    } catch (err) {
      warn('Redis read failed, reading from the database', err)
      return loader()
    }
    const call: Call = { redis, key: fullKey, ttl: ttlSeconds, opts, tokens: state.tokens, seqs }
    const entry = state.raw ? parseEntry(state.raw) : null
    if (entry && entry.t.join(',') === state.tokens.join(',')) {
      const at = now()
      if (at < entry.f) {
        remember(call, entry.payload, entry.f - at)
        return decode<T>(entry.payload)
      }
      if (at < entry.s) {
        refresh(call, loader)
        return decode<T>(entry.payload)
      }
    }
    const loaded = await load(call, loader)
    return 'payload' in loaded ? decode<T>(loaded.payload) : (loaded.value as T)
  }

  function scheduleRetry() {
    if (retryTimer) return
    retryTimer = setTimeout(() => {
      retryTimer = null
      void publishPending()
    }, retryDelay)
    retryTimer.unref?.()
    retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS)
  }

  async function publishPending(): Promise<void> {
    if (!client || !pending.size) return
    const redis = client
    if (redis.status !== 'ready') return scheduleRetry()
    const batch = [...pending]
    const tags = batch.map(([tag]) => tag)
    try {
      await Promise.all(tags.map(tag => redis.set(tagKey(tag), newToken(), 'EX', TAG_TTL_S)))
      await redis.publish(INVALIDATE_CHANNEL, JSON.stringify({ tags, from: instance }))
      for (const [tag, at] of batch) if (pending.get(tag) === at) pending.delete(tag)
      retryDelay = 500
    } catch (err) {
      warn('Cache invalidation failed, retrying', err)
      scheduleRetry()
    }
  }

  /** Call after the write has committed. Never throws. */
  async function invalidateTags(tags: string[]): Promise<void> {
    if (!tags.length) return
    evictLocal(tags)
    if (!connection()) return
    for (const tag of tags) pending.set(tag, ++generation)
    await publishPending()
  }

  /** For caches kept elsewhere in this process. The tag is '*' after a reconnect. */
  function onInvalidate(handler: (tag: string) => void): () => void {
    handlers.add(handler)
    return () => {
      handlers.delete(handler)
    }
  }

  return { getOrSet, invalidateTags, onInvalidate, listen }
}

export type Cache = ReturnType<typeof createCache>
