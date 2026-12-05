// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { createCache } from '@/lib/cache/core'

// Two "replicas" share one fake Redis: data, and a pub/sub bus.
function fakeRedis() {
  const data = new Map<string, { value: string; expiresAt?: number }>()
  const listeners: Array<(channel: string, message: string) => void> = []
  const world = { now: 1_000_000, data }
  const read = (key: string) => {
    const item = data.get(key)
    return item && (item.expiresAt === undefined || item.expiresAt > world.now) ? item.value : null
  }
  const emitter = () => {
    const handlers = new Map<string, Array<(...args: any[]) => void>>()
    return {
      on: (event: string, fn: (...args: any[]) => void) => void handlers.set(event, [...(handlers.get(event) ?? []), fn]),
      emit: (event: string, ...args: any[]) => handlers.get(event)?.forEach(fn => fn(...args)),
    }
  }
  const replica = () => {
    const client = {
      ...emitter(),
      status: 'ready',
      mget: vi.fn(async (...keys: string[]) => keys.map(read)),
      set: vi.fn(async (key: string, value: string, ...args: (string | number)[]) => {
        if (args.includes('NX') && read(key) !== null) return null
        const ms = args[0] === 'PX' ? Number(args[1]) : args[0] === 'EX' ? Number(args[1]) * 1000 : undefined
        data.set(key, { value, expiresAt: ms ? world.now + ms : undefined })
        return 'OK'
      }),
      del: vi.fn(async (key: string) => void data.delete(key)),
      publish: vi.fn(async (channel: string, message: string) => listeners.forEach(fn => fn(channel, message))),
    }
    const events = emitter()
    const subscriber = {
      ...events,
      status: 'ready',
      subscribe: vi.fn(async () => void listeners.push((c, m) => events.emit('message', c, m))),
    }
    const connect = vi.fn(() => client)
    const cache = createCache({
      connect,
      subscriber: () => subscriber,
      disabled: () => false,
      release: 'r1',
      now: () => world.now,
      random: () => 0.5,
      log: () => {},
    })
    return { cache, client, subscriber, connect }
  }
  return { world, replica }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const value = <T>(v: T) => vi.fn(async () => v)

describe('getOrSet', () => {
  it('loads once, then serves a private copy that keeps Dates', async () => {
    const { cache } = fakeRedis().replica()
    const load = value({ at: new Date(0), tags: ['a'] })
    const first = await cache.getOrSet('k', 60, load)
    first.tags.push('mutated')
    const second = await cache.getOrSet('k', 60, load)
    expect(load).toHaveBeenCalledTimes(1)
    expect(second.at).toBeInstanceOf(Date)
    expect(second.tags).toEqual(['a'])
  })

  it('shares one load between concurrent misses', async () => {
    const { cache } = fakeRedis().replica()
    let finish!: (v: string) => void
    const load = vi.fn(() => new Promise<string>(resolve => (finish = resolve)))
    const reads = [cache.getOrSet('k', 60, load, { tags: ['t'] }), cache.getOrSet('k', 60, load, { tags: ['t'] })]
    await tick()
    finish('v')
    expect(await Promise.all(reads)).toEqual(['v', 'v'])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('serves stale within swr while one refresh runs', async () => {
    const { world, replica } = fakeRedis()
    const { cache } = replica()
    await cache.getOrSet('k', 10, value('one'), { swr: 30 })
    world.now += 11_000
    const load = value('two')
    const background = vi.fn(<T>(fn: () => Promise<T>) => fn())
    expect(await cache.getOrSet('k', 10, load, { swr: 30, background: background as <T>(load: () => Promise<T>) => Promise<T> })).toBe('one')
    await tick()
    expect(background).toHaveBeenCalledTimes(1)
    expect(await cache.getOrSet('k', 10, load, { swr: 30 })).toBe('two')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('loads again past the stale window', async () => {
    const { world, replica } = fakeRedis()
    const { cache } = replica()
    await cache.getOrSet('k', 10, value('one'), { swr: 5 })
    world.now += 16_000
    expect(await cache.getOrSet('k', 10, value('two'), { swr: 5 })).toBe('two')
  })

  it('does not store null or a value the caller rejects', async () => {
    const { cache } = fakeRedis().replica()
    const missing = value(null)
    await cache.getOrSet('missing', 60, missing)
    await cache.getOrSet('missing', 60, missing)
    expect(missing).toHaveBeenCalledTimes(2)
    const empty = value([])
    const keep = (rows: unknown[]) => rows.length > 0
    await cache.getOrSet('empty', 60, empty, { keep })
    await cache.getOrSet('empty', 60, empty, { keep })
    expect(empty).toHaveBeenCalledTimes(2)
  })

  it('passes loader errors to every waiter and does not cache them', async () => {
    const { cache } = fakeRedis().replica()
    await expect(cache.getOrSet('k', 60, async () => Promise.reject(new Error('db down')))).rejects.toThrow('db down')
    expect(await cache.getOrSet('k', 60, value('ok'))).toBe('ok')
  })
})

describe('bypass', () => {
  it('reads straight through when disabled, without connecting', async () => {
    const connect = vi.fn()
    const cache = createCache({ connect, subscriber: vi.fn(), disabled: () => true, release: 'r1' })
    const load = value('v')
    await cache.getOrSet('k', 60, load)
    await cache.getOrSet('k', 60, load)
    expect(load).toHaveBeenCalledTimes(2)
    expect(connect).not.toHaveBeenCalled()
  })

  it('reads straight through with no Redis, or one that is not ready or fails', async () => {
    const none = createCache({ connect: () => null, subscriber: vi.fn(), disabled: () => false, release: 'r1' })
    expect(await none.getOrSet('k', 60, value('db'))).toBe('db')

    const { cache, client } = fakeRedis().replica()
    client.status = 'connecting'
    expect(await cache.getOrSet('k', 60, value('db'))).toBe('db')
    expect(client.mget).not.toHaveBeenCalled()

    client.status = 'ready'
    client.mget.mockRejectedValueOnce(new Error('timeout'))
    expect(await cache.getOrSet('k', 60, value('db'))).toBe('db')
  })
})

describe('invalidation', () => {
  it('never serves a stale value after its tag was bumped', async () => {
    const { cache } = fakeRedis().replica()
    await cache.getOrSet('k', 10, value('one'), { swr: 60, tags: ['t'] })
    await cache.invalidateTags(['t'])
    expect(await cache.getOrSet('k', 10, value('two'), { swr: 60, tags: ['t'] })).toBe('two')
  })

  it('discards a load that was running while the write happened', async () => {
    const { cache } = fakeRedis().replica()
    let finish!: (v: string) => void
    const first = cache.getOrSet('k', 60, () => new Promise<string>(resolve => (finish = resolve)), { tags: ['t'] })
    await tick()
    await cache.invalidateTags(['t'])
    finish('before the write')
    await first
    expect(await cache.getOrSet('k', 60, value('after'), { tags: ['t'] })).toBe('after')
  })

  it('clears another replica, and tells its listeners', async () => {
    const world = fakeRedis()
    const a = world.replica()
    const b = world.replica()
    await b.cache.getOrSet('k', 60, value('one'), { tags: ['t'] })
    const heard = vi.fn()
    b.cache.onInvalidate(heard)
    await a.cache.invalidateTags(['t'])
    expect(heard).toHaveBeenCalledWith('t')
    expect(await b.cache.getOrSet('k', 60, value('two'), { tags: ['t'] })).toBe('two')
  })

  it('does not open a subscriber just to publish', async () => {
    const { cache, subscriber, client } = fakeRedis().replica()
    await cache.invalidateTags(['t'])
    expect(client.publish).toHaveBeenCalledTimes(1)
    expect(subscriber.subscribe).not.toHaveBeenCalled()
  })

  it('reads the database until a bump that could not be sent has been', async () => {
    const { cache, client } = fakeRedis().replica()
    await cache.getOrSet('k', 60, value('one'), { tags: ['t'] })
    client.status = 'reconnecting'
    await cache.invalidateTags(['t'])
    client.status = 'ready'
    expect(await cache.getOrSet('k', 60, value('two'), { tags: ['t'] })).toBe('two')
    client.emit('ready')
    await tick()
    expect(client.publish).toHaveBeenCalledTimes(1)
    expect(await cache.getOrSet('k', 60, value('three'), { tags: ['t'] })).toBe('three')
  })

  it('drops everything held in the process after a reconnect', async () => {
    const { cache, subscriber } = fakeRedis().replica()
    const heard = vi.fn()
    cache.onInvalidate(heard)
    cache.listen()
    await tick()
    subscriber.emit('close')
    subscriber.emit('ready')
    await tick()
    expect(heard).toHaveBeenCalledWith('*')
  })
})
