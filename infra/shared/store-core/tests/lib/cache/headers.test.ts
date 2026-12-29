// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { cacheHeaders, SESSION_COOKIES, PUBLIC_PAGES } = require('../../../next.cache-headers')
const { pathToRegexp } = require('next/dist/compiled/path-to-regexp')
const ROOT = fileURLToPath(new URL('../../../../../../', import.meta.url))

type Rule = { source: string; missing?: Array<{ type: string; key?: string }>; headers: Array<{ key: string; value: string }> }
const matching = (rules: Rule[], url: string) => rules.filter(r => pathToRegexp(r.source, []).test(url))
// Next lets the last matching rule win.
const cacheControl = (rules: Rule[], url: string) => matching(rules, url).at(-1)?.headers[0].value

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return routeFiles(path)
    return entry.name === 'route.ts' ? [path] : []
  })
}
const urlOf = (appDir: string, file: string) =>
  file.slice(appDir.length).replace(/\/route\.ts$/, '').replace(/\/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, 'x')

describe('cache header rules', () => {
  it.each(['admin', 'business', 'controller', 'storefront'])('never takes no-transform away from a stream in %s', app => {
    const appDir = join(ROOT, `${app}-service/src/app`)
    if (!existsSync(join(appDir, 'api'))) return
    const rules: Rule[] = cacheHeaders(app, {})
    const clobbered = routeFiles(join(appDir, 'api'))
      .filter(file => /\/stream\/route\.ts$/.test(file) || /sseStream\(|sseResponse\(|text\/event-stream|no-transform/.test(readFileSync(file, 'utf8')))
      .map(file => urlOf(appDir, file))
      .filter(url => cacheControl(rules, url)?.includes('no-transform') === false)
    expect(clobbered).toEqual([])
  })

  it('keeps personal APIs private and public APIs as their routes set them', () => {
    const rules: Rule[] = cacheHeaders('storefront', {})
    for (const url of ['/api/cart', '/api/checkout/summary', '/api/account/coupons', '/api/auth/me', '/api/orders/1']) {
      expect(cacheControl(rules, url)).toBe('private, no-store')
    }
    for (const url of ['/api/products/listing', '/api/home', '/api/support/attachments/1', '/api/vault/pdf-worker']) {
      expect(cacheControl(rules, url)).toBeUndefined()
    }
    expect(cacheControl(cacheHeaders('admin', {}), '/api/admin/orders')).toBe('private, no-store')
    expect(cacheHeaders('showcase', {})).toEqual([])
  })

  it('marks no page public unless the build asks', () => {
    const off: Rule[] = cacheHeaders('storefront', {})
    for (const url of ['/', '/products', '/products/drill', '/robots.txt']) expect(matching(off, url)).toEqual([])
    expect(cacheHeaders('admin', { CDN_PUBLIC_PAGES: '1' })).toEqual(cacheHeaders('admin', {}))
  })

  it('marks only anonymous shop pages public', () => {
    const on: Rule[] = cacheHeaders('storefront', { CDN_PUBLIC_PAGES: '1' })
    for (const url of ['/cart', '/checkout', '/account/orders', '/wishlist', '/support', '/r/abc', '/pay/abc']) {
      expect(matching(on, url)).toEqual([])
    }
    for (const source of PUBLIC_PAGES) {
      const rule = on.find(r => r.source === source)!
      const missing = rule.missing!.map(m => `${m.type}:${m.key ?? ''}`)
      expect(missing).toEqual(expect.arrayContaining([...SESSION_COOKIES.map((c: string) => `cookie:${c}`), 'header:rsc', 'query:preview']))
    }
    expect(cacheControl(on, '/products/drill')).toContain('s-maxage=60')
  })
})
