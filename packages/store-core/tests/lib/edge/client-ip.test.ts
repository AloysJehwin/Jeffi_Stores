import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { clientIp } from '@/lib/edge/client-ip'

const bag = (o: Record<string, string>) => {
  const m = new Map(Object.entries(o).map(([k, v]): [string, string] => [k.toLowerCase(), v]))
  return { get: (k: string) => m.get(k.toLowerCase()) ?? null }
}

const SECRET = 's3cret-edge-value'
const edge = { 'x-jeffi-edge': SECRET }

describe('clientIp', () => {
  const saved = process.env.EDGE_ORIGIN_SECRET
  beforeEach(() => {
    delete process.env.EDGE_ORIGIN_SECRET
  })
  afterEach(() => {
    if (saved === undefined) delete process.env.EDGE_ORIGIN_SECRET
    else process.env.EDGE_ORIGIN_SECRET = saved
  })

  // Until the secret is set the lookup is the old one: first X-Forwarded-For entry, then x-real-ip.
  const unset: Array<[string, Record<string, string>, string]> = [
    ['first xff entry', { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' }, '1.1.1.1'],
    ['xff beats x-real-ip', { 'x-forwarded-for': '1.1.1.1', 'x-real-ip': '3.3.3.3' }, '1.1.1.1'],
    ['x-real-ip without xff', { 'x-real-ip': '3.3.3.3' }, '3.3.3.3'],
    ['empty first xff entry falls to x-real-ip', { 'x-forwarded-for': ', 9.9.9.9', 'x-real-ip': '4.4.4.4' }, '4.4.4.4'],
    ['nothing', {}, '127.0.0.1'],
    ['viewer address ignored without a configured secret', { ...edge, 'cloudfront-viewer-address': '203.0.113.7:51234', 'x-forwarded-for': '1.1.1.1' }, '1.1.1.1'],
  ]
  it.each(unset)('secret unset: %s', (_name, headers, expected) => {
    expect(clientIp(bag(headers))).toBe(expected)
  })

  const set: Array<[string, Record<string, string>, string]> = [
    ['viewer ipv4', { ...edge, 'cloudfront-viewer-address': '203.0.113.7:51234', 'x-real-ip': '5.5.5.5' }, '203.0.113.7'],
    ['viewer ipv6, last part is the port', { ...edge, 'cloudfront-viewer-address': '2001:db8::1:51234' }, '2001:db8::1'],
    ['viewer ipv6 in brackets', { ...edge, 'cloudfront-viewer-address': '[2001:db8::1]:443' }, '2001:db8::1'],
    ['wrong secret of the same length ignores the viewer', { 'x-jeffi-edge': 's3cret-edge-valuX','cloudfront-viewer-address': '203.0.113.7:51234', 'x-real-ip': '5.5.5.5' }, '5.5.5.5'],
    ['secret of another length does not throw', { 'x-jeffi-edge': 'x', 'cloudfront-viewer-address': '203.0.113.7:51234', 'x-real-ip': '5.5.5.5' }, '5.5.5.5'],
    ['no edge header ignores the viewer', { 'cloudfront-viewer-address': '203.0.113.7:51234', 'x-real-ip': '5.5.5.5' }, '5.5.5.5'],
    ['viewer without a port', { ...edge, 'cloudfront-viewer-address': '203.0.113.7', 'x-real-ip': '5.5.5.5' }, '5.5.5.5'],
    ['viewer that is not an address', { ...edge, 'cloudfront-viewer-address': '999.1.1.1:80', 'x-real-ip': '5.5.5.5' }, '5.5.5.5'],
    ['x-real-ip beats a forged xff', { 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '5.5.5.5' }, '5.5.5.5'],
    ['right-most xff entry', { 'x-forwarded-for': '6.6.6.6, 10.0.0.2' }, '10.0.0.2'],
    ['right-most xff skips an empty tail', { 'x-forwarded-for': '6.6.6.6, 10.0.0.2,' }, '10.0.0.2'],
    ['nothing', {}, '127.0.0.1'],
  ]
  it.each(set)('secret set: %s', (_name, headers, expected) => {
    process.env.EDGE_ORIGIN_SECRET = SECRET
    expect(clientIp(bag(headers))).toBe(expected)
  })
})
