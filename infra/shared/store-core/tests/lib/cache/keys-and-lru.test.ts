// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { PLANS_TAG, entryKey, scopeFor, stableStringify, storeTag, tagDomain, writeTags } from '@/lib/cache/keys'
import { cacheActive, cacheConfigured } from '@/lib/cache'
import { cacheDisabled, cacheRedisUrl, cacheRelease } from '@/lib/cache/config'
import { Lru } from '@/lib/cache/lru'
import { decode, encode } from '@/lib/cache/serialize'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'

describe('keys', () => {
  it('is the same for equal args and different per store, namespace and args', () => {
    const key = entryKey('t1', 'listing', { a: 1, b: 2 })
    expect(entryKey('t1', 'listing', { b: 2, a: 1, c: undefined })).toBe(key)
    expect(entryKey('t2', 'listing', { a: 1, b: 2 })).not.toBe(key)
    expect(entryKey('t1', 'facets', { a: 1, b: 2 })).not.toBe(key)
    expect(entryKey('t1', 'listing', { a: 1, b: '2' })).not.toBe(key)
    expect(stableStringify([{ z: null, a: new Date(0) }])).toBe('[{"a":"1970-01-01T00:00:00.000Z","z":null}]')
  })

  it('refuses a segment that could reach into another scope', () => {
    expect(() => entryKey('t1:t2', 'listing', {})).toThrow()
    expect(() => storeTag('', 'catalog')).toThrow()
  })

  it('scopes by tenant, and bumps both names of the platform store', () => {
    expect(scopeFor({ tenantId: 'abc' })).toBe('abc')
    expect(scopeFor(null)).toBe('platform')
    expect(writeTags('abc', ['catalog'])).toEqual(['store:abc:catalog'])
    const both = ['store:platform:site', `store:${FLAGSHIP_TENANT_ID}:site`]
    expect(writeTags('platform', ['site'])).toEqual(both)
    expect(writeTags(FLAGSHIP_TENANT_ID, ['site'])).toEqual(both)
    expect(tagDomain('store:abc:settings')).toBe('settings')
    expect(tagDomain(PLANS_TAG)).toBe('plans')
    expect(tagDomain('other')).toBeNull()
  })
})

describe('config', () => {
  it('needs a Redis URL and honours the kill switch', () => {
    expect(cacheRedisUrl({})).toBeNull()
    expect(cacheRedisUrl({ REDIS_URL: 'redis://a', CACHE_REDIS_URL: 'redis://b' })).toBe('redis://b')
    expect(cacheDisabled({ CACHE_DISABLED: '1' })).toBe(true)
    expect(cacheDisabled({})).toBe(false)
    expect(cacheRelease({ NEXT_PUBLIC_GIT_SHA: 'abcdef0123456789' })).toBe('abcdef012345')
    expect(cacheRelease({})).toBe('dev')
    expect(cacheActive()).toBe(cacheConfigured() && !cacheDisabled())
  })
})

describe('Lru', () => {
  it('evicts by age of use, size, time and tag', () => {
    let now = 0
    const lru = new Lru(2, 10, () => now)
    lru.set('a', '1', 100, ['x'])
    lru.set('b', '2', 100)
    lru.get('a')
    lru.set('c', '3', 100)
    expect([lru.get('a'), lru.get('b'), lru.get('c')]).toEqual(['1', undefined, '3'])
    lru.deleteByTag('x')
    expect(lru.get('a')).toBeUndefined()
    lru.set('big', 'x'.repeat(11), 100)
    expect(lru.get('big')).toBeUndefined()
    lru.set('d', 'x'.repeat(10), 100)
    expect(lru.size).toBe(1)
    now = 101
    expect(lru.get('d')).toBeUndefined()
  })
})

describe('serialize', () => {
  it('round-trips nested and invalid dates', () => {
    const out = decode<any>(encode({ list: [{ at: new Date(5) }], bad: new Date('nope'), none: undefined }))
    expect(out.list[0].at.getTime()).toBe(5)
    expect(Number.isNaN(out.bad.getTime())).toBe(true)
    expect(decode(encode(undefined))).toBeNull()
  })
})
