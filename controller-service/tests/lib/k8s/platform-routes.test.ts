import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { routeFor } from '@/lib/service-routing'
import { matchIngress } from '../../../../infra/shared/store-core/tests/helpers/traefik-match'
import { platformIngressRoutes, renderPlatformRoutes, ROUTES_PATH } from '../../../../infra/deploy/k8s/gen-routes'

const K8S_DIR = join(__dirname, '../../../../infra/deploy/k8s')
const PLATFORM_DIR = join(K8S_DIR, 'platform')

const PATHS = [
  '/', '/products/drill', '/api/products', '/api/admin/orders', '/api/admin/ecom/kyc', '/api/cron/cancel-stale-orders',
  '/api/cron/wallet-drift', '/api/internal/import/worker', '/api/ecom/onboard', '/api/webhooks/razorpay', '/api/certportal/certs',
  '/_next/static/chunks/a.js', '/_next/image', '/_admin/_next/static/a.js', '/_business/_next/static/a.js',
  '/_controller/_next/static/a.js', '/images/logo.png', '/manifest.webmanifest', '/admin', '/admin/orders', '/admin/ecom',
  '/business', '/business/signin', '/ecom', '/ecom/customers', '/certportal', '/legal/terms', '/settings/compute-pricing',
  '/settings/ai-pricing', '/settings/site-controls', '/login', '/tenants', '/pricing', '/api/admin/settings/providers',
]

describe('platform routes (49-routes.yaml)', () => {
  it('matches what gen-routes.ts renders', () => {
    expect(readFileSync(ROUTES_PATH, 'utf8')).toBe(renderPlatformRoutes())
  })

  // The platform's own hosts, and hosts no store claims (the catch-all), go where routeFor says.
  const HOSTS = [
    'jeffistores.in', 'www.jeffistores.in', 'forms.jeffistores.in', 'vault.jeffistores.in', 'business.jeffistores.in',
    'certificate.jeffistores.in', 'ecom.jeffistores.in', 'admin.jeffistores.in', 'controller.jeffistores.in',
    'unknown.jeffistores.in', 'admin-unknown.jeffistores.in', 'unknown.business.jeffistores.in', 'vault-unknown.jeffistores.in',
  ]
  const secure = platformIngressRoutes().filter(o => o.spec.entryPoints.includes('websecure'))
  for (const host of HOSTS) {
    it(host, () => {
      for (const path of PATHS) {
        const hit = matchIngress(secure, host, path)
        expect(hit?.route.services[0].name, `${host}${path}`).toBe(`jeffi-stores-${routeFor(host, path)}-service`)
      }
    })
  }

  it('serves the apps over HTTPS only; :80 is left to the redirect', () => {
    const others: string[] = []
    for (const f of (readdirSync(K8S_DIR, { recursive: true }) as string[]).filter(f => f.endsWith('.yaml'))) {
      for (const doc of readFileSync(join(K8S_DIR, f), 'utf8').split(/^---$/m)) {
        if (!/^kind: IngressRoute$/m.test(doc) || /^ +entryPoints: \["?websecure"?\]$/m.test(doc)) continue
        others.push(/^metadata:[\s{]*"?name"?: *"?([\w-]+)/m.exec(doc)?.[1] ?? f)
      }
    }
    expect(others).toEqual(['http-to-https'])
  })

  it('clears certificate headers first, and passes a verified certificate on only where one is required', () => {
    for (const o of platformIngressRoutes()) {
      const admin = o.metadata.name === 'jeffi-stores-admin'
      expect(o.spec.tls, o.metadata.name).toEqual(admin ? { options: { name: 'platform-mtls', namespace: 'jeffi-edge' } } : {})
      for (const r of o.spec.routes) {
        const names = (r.middlewares ?? []).map(m => m.name)
        expect(names[0], `${o.metadata.name}: ${r.match}`).toBe('strip-client-cert')
        expect(names.includes('pass-client-cert'), `${o.metadata.name}: ${r.match}`).toBe(admin)
      }
    }
  })

  const named = (o: any) => (o?.route.middlewares ?? []).map((m: any) => m.name).filter((n: string) => n.startsWith('class-'))

  it('gives auth, webhooks, pages and assets their own class, retrying only GET pages and assets', () => {
    const cls = (host: string, path: string, method = 'GET') => named(matchIngress(secure, host, path, method))
    // The hosts behind CloudFront (https-only to the origin) use the -cf chains, which key on the viewer address.
    expect(cls('jeffistores.in', '/')).toEqual(['class-page-get-cf'])
    expect(cls('www.jeffistores.in', '/')).toEqual(['class-page-get-cf'])
    expect(cls('forms.jeffistores.in', '/')).toEqual(['class-page-get-cf'])
    expect(cls('jeffistores.in', '/', 'POST')).toEqual(['class-page-cf'])
    expect(cls('jeffistores.in', '/api/products')).toEqual(['class-page-cf'])
    expect(cls('jeffistores.in', '/api/auth/send-otp', 'POST')).toEqual(['class-auth-cf'])
    expect(cls('jeffistores.in', '/api/auth/rt', 'POST')).toEqual(['class-page-cf'])
    expect(cls('vault.jeffistores.in', '/')).toEqual(['class-page-get'])
    expect(cls('admin.jeffistores.in', '/api/admin/mfa/verify', 'POST')).toEqual(['class-auth'])
    expect(cls('controller.jeffistores.in', '/api/controller/auth/start', 'POST')).toEqual(['class-auth'])
    expect(cls('jeffistores.in', '/api/webhooks/razorpay', 'POST')).toEqual(['class-webhook-cf'])
    expect(cls('jeffistores.in', '/storefront/v4/orders', 'POST')).toEqual(['class-webhook-cf'])
    expect(cls('admin.jeffistores.in', '/orders')).toEqual(['class-admin'])
    expect(cls('jeffistores.in', '/_next/static/chunks/a.js')).toEqual(['class-static-cf'])
  })

  // Class splits share their rule's priority, so no two may match one request.
  it('matches each request with one route', () => {
    for (const o of platformIngressRoutes()) {
      for (const host of HOSTS) {
        for (const path of [...PATHS, '/api/auth/login', '/api/admin/auth/google', '/api/webhooks', '/failureinventory/update']) {
          for (const method of ['GET', 'POST']) {
            const hits = o.spec.routes.filter(r => matchIngress([{ ...o, spec: { routes: [r] } }], host, path, method))
            const top = Math.max(0, ...hits.map(r => r.priority))
            expect(hits.filter(r => r.priority === top).length, `${o.metadata.name} ${method} ${host}${path}`).toBeLessThanOrEqual(1)
          }
        }
      }
    }
  })

  it('names only middlewares and a transport that 30-edge.yaml defines', () => {
    const edge = readFileSync(join(PLATFORM_DIR, '30-edge.yaml'), 'utf8')
    const defined = new Set([...edge.matchAll(/^metadata: \{ name: ([a-z0-9-]+), namespace: jeffi-edge \}/gm)].map(m => m[1]))
    const routes = platformIngressRoutes().flatMap(o => o.spec.routes)
    const used = [...routes.flatMap(r => (r.middlewares ?? []).map(m => m.name)), ...[...edge.matchAll(/\{ name: ([a-z0-9-]+) \}/g)].map(m => m[1])]
    for (const name of used) expect(defined, name).toContain(name)
    for (const r of routes) expect(r.services[0].serversTransport).toBe('jeffi-edge-backend@kubernetescrd')
    expect(defined).toContain('backend')
  })

  // Traefik takes a 502 our own app wrote for a dead pod, without a minimum of requests: one closed a quiet store.
  it('has no circuit breaker on any chain', () => {
    expect(readFileSync(join(PLATFORM_DIR, '30-edge.yaml'), 'utf8')).not.toMatch(/^ *circuitBreaker:/m)
  })

  it('keeps the catch-all below every other platform route', () => {
    const catchAll = platformIngressRoutes().find(o => o.metadata.name === 'jeffi-stores-catch-all')!
    const top = Math.max(...catchAll.spec.routes.map(r => r.priority))
    // Other manifests: an explicit priority, or Traefik's default (the rule's length).
    const others: number[] = []
    for (const f of readdirSync(PLATFORM_DIR).filter(f => f.endsWith('.yaml') && f !== '49-routes.yaml')) {
      const lines = readFileSync(join(PLATFORM_DIR, f), 'utf8').split('\n')
      lines.forEach((l, i) => {
        const m = /^\s*- match: (.+)$/.exec(l)
        if (!m || m[1].startsWith('HostRegexp(`.+`)')) return // the HTTP→HTTPS redirect, on the web entry point only
        const p = /^\s*priority: (\d+)/.exec(lines[i + 1] ?? '')
        others.push(p ? Number(p[1]) : m[1].length)
      })
    }
    expect(others.length).toBeGreaterThan(0)
    expect(top).toBeLessThan(Math.min(...others))
  })
})
