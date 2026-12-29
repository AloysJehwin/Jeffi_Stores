import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockResolveTenant, mockVerifyToken } = vi.hoisted(() => ({
  mockResolveTenant: vi.fn(),
  mockVerifyToken: vi.fn(),
}))

vi.mock('@/lib/auth/jwt', () => ({
  verifyToken: mockVerifyToken,
  verifyBusinessToken: vi.fn(),
  authenticateAdmin: vi.fn(),
}))
vi.mock('@/lib/shared/rate-limit', () => ({ applyRateLimit: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/auth/scopes', () => ({
  getScopeForPath: vi.fn().mockReturnValue(null),
  hasScope: vi.fn().mockReturnValue(true),
  isPlatformAdmin: vi.fn().mockReturnValue(true),
}))
vi.mock('@/lib/auth/auth-sessions', () => ({ resolveSession: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/tenancy/tenant-mtls', () => ({
  decodeClientCertHeader: vi.fn().mockReturnValue('pem'),
  verifyTenantClientCert: vi.fn().mockResolvedValue({ ok: true, serial: 'AB', commonName: 'owner' }),
}))
vi.mock('@/lib/tenant-registry', async () => {
  const actual = await vi.importActual<typeof import('@/lib/tenant-registry')>('@/lib/tenant-registry')
  return { ...actual, resolveTenantFromHost: mockResolveTenant }
})

import { middleware } from '@/middleware'
import { adminCookieNameForHost } from '@/lib/auth/admin-cookie'
import { ap } from '@/lib/shared/admin-path'
import { verifyTenantClientCert } from '@/lib/tenancy/tenant-mtls'

const ACTIVE = {
  tenantId: 't-1',
  slug: 'acme',
  displayName: 'Acme',
  plan: 'basic',
  infra: {
    rdsEndpoint: 'ep',
    rdsDb: 'jeffi_stores',
    rdsPort: 5432,
    dbSecretRef: null,
    iamAuth: true,
    s3Bucket: 'b',
    region: 'us-east-1',
  },
}

function req(url: string, host: string, opts: { admin?: boolean } = {}) {
  const r = new NextRequest(url, {
    headers: new Headers({ host, 'x-forwarded-host': host, 'x-client-cert': 'pem' }),
  })
  if (opts.admin) r.cookies.set(adminCookieNameForHost(host), 'deadbeef')
  return r
}

describe('an admin host serves the panel at the root, never under /admin', () => {
  beforeEach(() => {
    mockResolveTenant.mockReset()
    mockResolveTenant.mockResolvedValue(null)
    mockVerifyToken.mockReset()
    mockVerifyToken.mockResolvedValue({ adminId: 'a-1', role: 'admin', scopes: [], email: 'a@x.test' })
  })

  it('sends the moved platform pages to the controller host, query intact', async () => {
    for (const [from, to] of [
      ['/admin/ecom/customers/abc?tab=overview', '/tenants/abc?tab=overview'],
      ['/ecom/customers/abc/view?tab=kyc', '/tenants/abc?tab=kyc'],
      ['/ecom/configuration?tab=messaging', '/pricing?tab=messaging'],
      ['/settings/ai-pricing', '/pricing?tab=ai'],
      ['/admin/settings/compute-pricing', '/pricing'],
      // The controller's alerts in the admin bell, the stored ones too.
      ['/outreach/calls/c1', '/workflows/calls/c1'],
      ['/workflows/contacts/k1', '/workflows/contacts/k1'],
      ['/admin/workflows/runs/r1', '/workflows/runs/r1'],
      ['/workflows?tab=insights', '/workflows?tab=insights'],
      ['/ecom/outreach?tab=program', '/workflows?tab=executions'],
      ['/outreach/workflows/w1', '/workflows/w1'],
    ]) {
      const res = await middleware(req(`https://admin.jeffistores.in${from}`, 'admin.jeffistores.in', { admin: true }))
      expect(res.status, from).toBe(308)
      expect(res.headers.get('location'), from).toBe(`https://controller.jeffistores.in${to}`)
    }
  })

  it('retires /admin/login on a tenant admin host', async () => {
    mockResolveTenant.mockResolvedValue(ACTIVE)
    const res = await middleware(req('https://admin-acme.jeffistores.in/admin/login', 'admin-acme.jeffistores.in'))
    expect(res.status).toBe(308)
    expect(res.headers.get('location')).toBe('https://admin-acme.jeffistores.in/login')
  })

  it('sends a signed-out visitor to login with the page and tab to come back to', async () => {
    mockResolveTenant.mockResolvedValue(ACTIVE)
    const res = await middleware(req('https://admin-acme.jeffistores.in/google-ads?connected=google_ads&tab=conversions', 'admin-acme.jeffistores.in'))
    const loc = new URL(res.headers.get('location')!)
    expect(loc.pathname).toBe('/login')
    expect(loc.searchParams.get('callbackUrl')).toBe('/google-ads?connected=google_ads&tab=conversions')
  })

  it('sends a signed-out visitor at the admin root to plain login', async () => {
    mockResolveTenant.mockResolvedValue(ACTIVE)
    const res = await middleware(req('https://admin-acme.jeffistores.in/', 'admin-acme.jeffistores.in'))
    expect(res.headers.get('location')).toBe('https://admin-acme.jeffistores.in/login')
  })

  it('serves the install files signed out, without reading the session', async () => {
    mockResolveTenant.mockResolvedValue(ACTIVE)
    for (const path of ['/app.webmanifest', '/sw.js', '/offline', '/app-icon/192', '/app-icon/maskable']) {
      const res = await middleware(req(`https://admin-acme.jeffistores.in${path}`, 'admin-acme.jeffistores.in'))
      expect(res.headers.get('x-middleware-rewrite'), path).toBe(`https://admin-acme.jeffistores.in/admin${path}`)
      expect(res.headers.get('location'), path).toBeNull()
    }
    expect(mockVerifyToken).not.toHaveBeenCalled()
  })

  it('still asks a tenant admin host for its client certificate before the install files', async () => {
    mockResolveTenant.mockResolvedValue(ACTIVE)
    vi.mocked(verifyTenantClientCert).mockResolvedValueOnce({ ok: false, reason: 'no_cert' } as never)
    const res = await middleware(req('https://admin-acme.jeffistores.in/app.webmanifest', 'admin-acme.jeffistores.in'))
    expect(res.status).toBe(403)
  })

  it('does not serve the install files from a POST, or the sizes it does not draw', async () => {
    mockResolveTenant.mockResolvedValue(ACTIVE)
    const post = new NextRequest('https://admin-acme.jeffistores.in/sw.js', { method: 'POST', headers: { host: 'admin-acme.jeffistores.in', 'x-client-cert': 'pem' } })
    expect((await middleware(post)).headers.get('x-middleware-rewrite')).toBeNull()
    const odd = await middleware(req('https://admin-acme.jeffistores.in/app-icon/64', 'admin-acme.jeffistores.in'))
    expect(odd.headers.get('x-middleware-rewrite') ?? '').not.toContain('/admin/app-icon')
  })

  it('leaves /api/admin/* alone', async () => {
    const res = await middleware(
      req('https://admin.jeffistores.in/api/admin/products', 'admin.jeffistores.in', { admin: true })
    )
    expect(res.status).not.toBe(308)
  })

  it('does not touch a path merely starting with the letters admin, or workflows', async () => {
    for (const path of ['/administrators', '/workflowsx', '/outreachers']) {
      const res = await middleware(req(`https://admin.jeffistores.in${path}`, 'admin.jeffistores.in', { admin: true }))
      expect(res.status, path).not.toBe(308)
    }
  })
})

describe('ap() strips /admin on both admin host shapes', () => {
  it('strips on the platform admin host', () => {
    expect(ap('/admin/products', 'admin.jeffistores.in')).toBe('/products')
  })

  it('strips on a tenant admin host', () => {
    expect(ap('/admin/products', 'admin-acme.jeffistores.in')).toBe('/products')
  })

  it('keeps the prefix elsewhere', () => {
    expect(ap('/admin/products', 'jeffistores.in')).toBe('/admin/products')
  })

  it('maps a bare /admin to the root', () => {
    expect(ap('/admin', 'admin-acme.jeffistores.in')).toBe('/')
  })
})
