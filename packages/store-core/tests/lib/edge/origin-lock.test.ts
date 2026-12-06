import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { originLockRefuses } from '@/lib/edge/origin-lock'

const bag = (o: Record<string, string>) => {
  const m = new Map(Object.entries(o).map(([k, v]): [string, string] => [k.toLowerCase(), v]))
  return { get: (k: string) => m.get(k.toLowerCase()) ?? null }
}

const SECRET = 's3cret-edge-value'
const KEYS = ['EDGE_ORIGIN_ENFORCE', 'EDGE_ORIGIN_SECRET', 'EDGE_FRONTED_HOSTS'] as const

describe('originLockRefuses', () => {
  const saved = Object.fromEntries(KEYS.map(k => [k, process.env[k]]))
  beforeEach(() => {
    for (const k of KEYS) delete process.env[k]
    process.env.EDGE_ORIGIN_ENFORCE = '1'
    process.env.EDGE_ORIGIN_SECRET = SECRET
  })
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  const viaTraefik = { host: 'jeffistores.in', 'x-forwarded-for': '203.0.113.7' }
  const rows: Array<[string, Record<string, string>, boolean]> = [
    ['no edge header', viaTraefik, true],
    ['valid edge header', { ...viaTraefik, 'x-jeffi-edge': SECRET }, false],
    ['wrong secret of the same length', { ...viaTraefik, 'x-jeffi-edge': 's3cret-edge-valuX' }, true],
    ['secret of another length', { ...viaTraefik, 'x-jeffi-edge': 'x' }, true],
    ['x-real-ip alone counts as through Traefik', { host: 'jeffistores.in', 'x-real-ip': '203.0.113.7' }, true],
    ['host with a port', { ...viaTraefik, host: 'jeffistores.in:443' }, true],
    ['upper-case host', { ...viaTraefik, host: 'WWW.JeffiStores.in' }, true],
    ['forms host', { ...viaTraefik, host: 'forms.jeffistores.in' }, true],
    ['in-cluster caller: no forwarded headers', { host: 'jeffistores.in' }, false],
    ['in-cluster caller by service name', { host: 'jeffi-stores-storefront-service:3000' }, false],
    ['store host is not fronted', { ...viaTraefik, host: 'shop.example.com' }, false],
    ['store subdomain is not fronted', { ...viaTraefik, host: 'acme.jeffistores.in' }, false],
    ['no host at all', { 'x-forwarded-for': '203.0.113.7' }, false],
    ['forwarded host names a fronted host', { host: 'shop.example.com', 'x-forwarded-host': 'jeffistores.in', 'x-forwarded-for': '203.0.113.7' }, true],
    ['forwarded host list, fronted entry second', { host: 'shop.example.com', 'x-forwarded-host': 'evil.example, www.jeffistores.in', 'x-forwarded-for': '203.0.113.7' }, true],
    ['forwarded host fronted but edge secret valid', { host: 'shop.example.com', 'x-forwarded-host': 'jeffistores.in', 'x-forwarded-for': '203.0.113.7', 'x-jeffi-edge': SECRET }, false],
  ]
  it.each(rows)('%s', (_name, headers, expected) => {
    expect(originLockRefuses(bag(headers))).toBe(expected)
  })

  it('never refuses while the flag is off or not exactly 1', () => {
    for (const v of [undefined, '', '0', 'true']) {
      if (v === undefined) delete process.env.EDGE_ORIGIN_ENFORCE
      else process.env.EDGE_ORIGIN_ENFORCE = v
      expect(originLockRefuses(bag(viaTraefik))).toBe(false)
    }
  })

  it('never refuses without a configured secret, even with the flag on', () => {
    delete process.env.EDGE_ORIGIN_SECRET
    expect(originLockRefuses(bag(viaTraefik))).toBe(false)
    process.env.EDGE_ORIGIN_SECRET = ''
    expect(originLockRefuses(bag(viaTraefik))).toBe(false)
  })

  it('takes the fronted hosts from EDGE_FRONTED_HOSTS', () => {
    process.env.EDGE_FRONTED_HOSTS = ' Example.com , www.example.com:8443 ,'
    expect(originLockRefuses(bag({ ...viaTraefik, host: 'example.com' }))).toBe(true)
    expect(originLockRefuses(bag({ ...viaTraefik, host: 'www.example.com' }))).toBe(true)
    expect(originLockRefuses(bag(viaTraefik))).toBe(false)
  })

  it('falls back to the defaults when EDGE_FRONTED_HOSTS is blank', () => {
    process.env.EDGE_FRONTED_HOSTS = ''
    expect(originLockRefuses(bag(viaTraefik))).toBe(true)
  })
})
