import { describe, it, expect, afterEach } from 'vitest'
import { routeFor, servesRequest } from '@/lib/service-routing'

describe('routeFor', () => {
  it.each([
    // control plane
    ['ecom.jeffistores.in', '/', 'controller'],
    ['ecom.jeffistores.in', '/dashboard/store', 'controller'],
    ['ecom.jeffistores.in', '/legal/terms', 'storefront'],
    ['certificate.jeffistores.in', '/certs', 'controller'],
    ['certificate.jeffistores.in', '/api/dev-cli/start', 'controller'],
    ['certificate.localhost:3000', '/api/dev-cli/poll', 'controller'],
    ['admin.jeffistores.in', '/ecom/customers', 'controller'],
    ['admin.jeffistores.in', '/settings/compute-pricing', 'controller'],
    ['admin.jeffistores.in', '/api/admin/ecom/customers', 'controller'],
    ['admin.jeffistores.in', '/_controller/_next/static/chunks/a.js', 'controller'],
    ['controller.jeffistores.in', '/', 'controller'],
    ['controller.jeffistores.in', '/tenants/abc', 'controller'],
    ['controller.jeffistores.in', '/api/admin/ecom/customers/overview', 'controller'],
    ['controller.jeffistores.in', '/api/admin/settings/providers', 'admin'],
    ['controller.jeffistores.in', '/api/controller/auth/email-start', 'controller'],
    ['admin.jeffistores.in', '/api/controller/auth/email-start', 'storefront'],
    ['controller.localhost:3000', '/pricing', 'controller'],
    ['jeffistores.in', '/api/webhooks/razorpay', 'controller'],
    ['jeffistores.in', '/api/webhooks/twilio', 'controller'],
    ['jeffistores.in', '/api/internal/provisioning/worker', 'controller'],
    ['jeffistores.in', '/api/cron/fanout', 'controller'],
    ['jeffistores.in', '/api/cron/wallet-drift', 'controller'],
    // admin
    ['admin.jeffistores.in', '/', 'admin'],
    ['admin.jeffistores.in', '/settings', 'admin'],
    ['admin-acme.jeffistores.in', '/orders', 'admin'],
    ['admin-acme.jeffistores.in', '/ecom', 'admin'],
    ['admin-acme.jeffistores.in', '/api/admin/products', 'admin'],
    // admin.<a bought domain> is that store's admin, never the platform's ecom pages
    ['admin.acme.in', '/', 'admin'],
    ['admin.acme.in', '/ecom/customers', 'admin'],
    ['acme.in', '/admin', 'admin'],
    ['business.acme.in', '/', 'business'],
    ['invoice.acme.in', '/abc', 'storefront'],
    ['admin-acme.jeffistores.in', '/_admin/_next/static/chunks/a.js', 'admin'],
    ['acme.jeffistores.in', '/_business/_next/static/chunks/a.js', 'business'],
    ['admin-acme.jeffistores.in', '/_next/static/chunks/a.js', 'storefront'],
    ['jeffistores.in', '/_next/image', 'storefront'],
    ['acme.jeffistores.in', '/api/cron/cancel-stale-orders', 'admin'],
    // the store's public APIs answer every host
    ['admin-acme.jeffistores.in', '/api/orders/1/invoice', 'storefront'],
    ['acme.business.jeffistores.in', '/api/checkout', 'storefront'],
    ['acme.jeffistores.in', '/api/webhooks/razorpay/acme', 'storefront'],
    // business
    ['acme.business.jeffistores.in', '/', 'business'],
    ['business.localhost:3000', '/products', 'business'],
    // storefront, and public files on every host
    ['acme.jeffistores.in', '/', 'storefront'],
    ['shop.example.com', '/products/x', 'storefront'],
    ['vault-acme.jeffistores.in', '/library', 'storefront'],
    ['forms-acme.jeffistores.in', '/', 'storefront'],
    ['acme.business.jeffistores.in', '/images/business-hero.webp', 'storefront'],
    ['ecom.jeffistores.in', '/screenshots/a.png', 'storefront'],
    ['admin-acme.jeffistores.in', '/manifest.webmanifest', 'storefront'],
    ['admin-acme.jeffistores.in', '/_admin/_next/static/media/font.woff2', 'admin'],
  ])('%s%s → %s', (host, path, app) => {
    expect(routeFor(host, path)).toBe(app)
  })
})

describe('servesRequest', () => {
  afterEach(() => delete process.env.SERVICE_TENANT_SLUG)

  it('answers only what routeFor sends this app, plus probes', () => {
    expect(servesRequest('admin', { host: 'admin-acme.jeffistores.in', path: '/orders', tenantSlug: 'acme' })).toBe(true)
    expect(servesRequest('storefront', { host: 'admin-acme.jeffistores.in', path: '/orders', tenantSlug: 'acme' })).toBe(false)
    expect(servesRequest('controller', { host: 'acme.jeffistores.in', path: '/api/health', tenantSlug: 'acme' })).toBe(true)
    expect(servesRequest(null, { host: 'acme.jeffistores.in', path: '/ecom', tenantSlug: 'acme' })).toBe(true)
  })

  it("a store's pods refuse another store", () => {
    process.env.SERVICE_TENANT_SLUG = 'acme'
    expect(servesRequest('storefront', { host: 'acme.jeffistores.in', path: '/', tenantSlug: 'acme' })).toBe(true)
    expect(servesRequest('storefront', { host: 'other.jeffistores.in', path: '/', tenantSlug: 'other' })).toBe(false)
  })

  it("a store's pods take its own Razorpay webhook on the platform host, and no other store's", () => {
    process.env.SERVICE_TENANT_SLUG = 'acme'
    const at = (path: string, tenantSlug: string | null = null) =>
      servesRequest('storefront', { host: 'jeffistores.in', path, tenantSlug })
    expect(at('/api/webhooks/razorpay/acme')).toBe(true)
    expect(at('/api/webhooks/razorpay/other')).toBe(false)
    expect(at('/api/webhooks/razorpay')).toBe(false)
    expect(at('/')).toBe(false)
    expect(at('/api/webhooks/razorpay/acme', 'other')).toBe(false)
  })

  it("a store's pods take its own PhonePe webhook on the platform host too", () => {
    process.env.SERVICE_TENANT_SLUG = 'acme'
    const at = (path: string) => servesRequest('storefront', { host: 'jeffistores.in', path, tenantSlug: null })
    expect(at('/api/webhooks/upi/acme')).toBe(true)
    expect(at('/api/webhooks/upi/other')).toBe(false)
    expect(at('/api/webhooks/upi')).toBe(false)
  })
})
