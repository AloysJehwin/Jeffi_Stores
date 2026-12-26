import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks — vi.hoisted() ensures these are defined before vi.mock() factories run
// ---------------------------------------------------------------------------

const {
  mockVerifyToken,
  mockVerifyBusinessToken,
  mockVerifyExtensionToken,
  mockApplyRateLimit,
  mockGetScopeForPath,
  mockHasScope,
  mockQueryOne,
  mockControllerSession,
} = vi.hoisted(() => ({
  mockVerifyToken: vi.fn(),
  mockVerifyBusinessToken: vi.fn(),
  mockVerifyExtensionToken: vi.fn(),
  mockApplyRateLimit: vi.fn().mockResolvedValue(null),
  mockGetScopeForPath: vi.fn().mockReturnValue(null),
  mockHasScope: vi.fn().mockReturnValue(true),
  mockQueryOne: vi.fn(),
  mockControllerSession: vi.fn(),
}))

// The controller's own sessions (controller_sessions), resolved by middleware and the principal resolver.
vi.mock('@/lib/controller-auth/sessions', async importOriginal => ({
  ...(await importOriginal<object>()),
  resolveControllerSession: mockControllerSession,
}))

vi.mock('@/lib/auth/jwt', () => ({
  verifyToken: mockVerifyToken,
  verifyBusinessToken: mockVerifyBusinessToken,
  verifyExtensionToken: mockVerifyExtensionToken,
  authenticateAdmin: vi.fn(),
}))

// Service-account lookups in admin-principal.
vi.mock('@/lib/shared/db', () => ({ queryOne: mockQueryOne }))

vi.mock('@/lib/shared/rate-limit', () => ({
  applyRateLimit: mockApplyRateLimit,
}))

vi.mock('@/lib/auth/scopes', () => ({
  getScopeForPath: mockGetScopeForPath,
  hasScope: mockHasScope,
  isPlatformAdmin: (role: string) => role === 'administrator',
  roleMayHold: () => true,
  SAFE_CORE_SCOPE_KEYS: [],
  TENANT_SCOPE_KEYS: [],
  EVERY_PLAN_SCOPE_KEYS: [],
}))

// Jeffi Stores' service accounts go through its plan like any store's; the plan sells every scope here.
vi.mock('@/lib/auth/plan-gate', () => ({
  getTenantPlan: vi.fn(async () => ({ scopes: { size: 1, has: () => true }, plan: 'pro' })),
}))

// Import AFTER mocks are hoisted so the module picks up the stubs
import { middleware } from '@/middleware'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a NextRequest with a given URL + optional cookies.
 *  NOTE: the `host` header is stripped by the fetch implementation in the
 *  test environment; hostname routing uses `nextUrl.hostname` (from the URL)
 *  or `x-forwarded-host`.  Cookies are injected via the cookies store because
 *  the `cookie` header is also stripped. */
function makeNextRequest(
  url: string,
  opts: {
    host?: string
    cookies?: Record<string, string>
    headers?: Record<string, string>
  } = {}
): NextRequest {
  const req = new NextRequest(url, {
    headers: opts.headers ? new Headers(opts.headers) : undefined,
  })
  if (opts.cookies) {
    for (const [k, v] of Object.entries(opts.cookies)) {
      req.cookies.set(k, v)
    }
  }
  return req
}

/**
 * Read an identity header that middleware forwarded onto the REWRITTEN REQUEST.
 *
 * Middleware sets identity via `NextResponse.rewrite(url, { request: { headers } })`
 * rather than on the response, so that server components AND getPool()'s
 * x-tenant-slug bridge both observe it — that forwarding is what routes a tenant
 * admin's queries to the tenant's own RDS instead of the platform DB.
 *
 * Next encodes those forwarded request headers onto the response as
 * `x-middleware-request-<name>`. Falls back to the plain response header for the
 * routes that still set identity on the response directly.
 */
function forwardedRequestHeader(res: Response, name: string): string | null {
  return res.headers.get(`x-middleware-request-${name}`) ?? res.headers.get(name)
}

/** Opaque-session model: the cookie value is a bare session id and middleware calls the
 *  (mocked) verifyBusinessToken to resolve it. This sets the mock's return for the given
 *  claims and hands back a dummy opaque cookie value to put in the request. */
async function mintBusinessJwt(claims: Record<string, unknown> = {}): Promise<string> {
  mockVerifyBusinessToken.mockResolvedValue({
    userId: 'biz-001',
    email: 'biz@example.com',
    isBusiness: true,
    approvalStatus: 'approved',
    scopes: [],
    ...claims,
  })
  return 'biz-session-id'
}

const ADMIN_PAYLOAD = {
  adminId: 'admin-001',
  username: 'alice',
  role: 'super_admin',
  scopes: [] as string[],
}

const BIZ_PAYLOAD = {
  userId: 'biz-001',
  email: 'biz@example.com',
  isBusiness: true,
  approvalStatus: 'approved',
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('middleware', () => {
  beforeEach(() => {
    mockVerifyToken.mockResolvedValue(null)
    mockVerifyExtensionToken.mockResolvedValue(null)
    mockQueryOne.mockResolvedValue(null)
    mockApplyRateLimit.mockResolvedValue(null)
    mockGetScopeForPath.mockReturnValue(null)
    mockHasScope.mockReturnValue(true)
  })

  // -------------------------------------------------------------------------
  // www subdomain redirect
  // -------------------------------------------------------------------------
  describe('www subdomain', () => {
    it('redirects www to apex with 307', async () => {
      const req = makeNextRequest('https://www.jeffistores.in/products', {
        host: 'www.jeffistores.in',
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      const loc = res.headers.get('location') ?? ''
      expect(loc).toContain('jeffistores.in/products')
      expect(loc).not.toContain('www.')
    })

    it('sets Cache-Control no-store on www redirect', async () => {
      const req = makeNextRequest('https://www.jeffistores.in/', {
        host: 'www.jeffistores.in',
      })
      const res = await middleware(req)
      expect(res.headers.get('cache-control')).toBe('no-store, must-revalidate')
    })
  })

  // -------------------------------------------------------------------------
  // Admin subdomain — page routes
  // -------------------------------------------------------------------------
  describe('admin subdomain — page routes', () => {
    it('redirects to /login when no token is present', async () => {
      const req = makeNextRequest('https://admin.jeffistores.in/dashboard', {
        host: 'admin.jeffistores.in',
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/login')
    })

    it('rewrites to /admin/* and sets x-user-id header with valid token', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)

      const req = makeNextRequest('https://admin.jeffistores.in/dashboard', {
        host: 'admin.jeffistores.in',
        cookies: { admin_sid: 'valid.token.here' },
      })
      const res = await middleware(req)
      // Rewrite response is not a redirect
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(401)
      expect(forwardedRequestHeader(res, 'x-user-id')).toBe('admin-001')
    })

    it('passes through /login without calling verifyToken', async () => {
      const req = makeNextRequest('https://admin.jeffistores.in/login', {
        host: 'admin.jeffistores.in',
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(mockVerifyToken).not.toHaveBeenCalled()
    })
  })

  // -------------------------------------------------------------------------
  // Admin API paths
  // -------------------------------------------------------------------------
  describe('admin API paths', () => {
    it.each([
      '/api/admin/data-source/google/callback',
      '/api/admin/integrations/google/callback',
      '/api/admin/integrations/amazon/callback',
      '/api/admin/integrations/amazon/login',
      '/api/admin/social/callback',
    ])('lets the cookieless OAuth callback %s through (state is checked in the route)', async path => {
      const res = await middleware(makeNextRequest(`http://localhost${path}?code=x&state=y`))
      expect(res.status).not.toBe(401)
      expect(mockVerifyToken).not.toHaveBeenCalled()
    })

    it('still requires a session for the OAuth connect routes', async () => {
      const res = await middleware(makeNextRequest('http://localhost/api/admin/integrations/amazon/connect'))
      expect(res.status).toBe(401)
    })

    it('returns 401 JSON when no token provided for /api/admin/orders', async () => {
      const req = makeNextRequest('http://localhost/api/admin/orders', {
        host: 'localhost',
      })
      const res = await middleware(req)
      expect(res.status).toBe(401)
      const body = await res.json()
      expect(body).toHaveProperty('error')
    })

    it('returns 401 JSON for invalid/expired token on /api/admin/orders', async () => {
      mockVerifyToken.mockResolvedValue(null)
      const req = makeNextRequest('http://localhost/api/admin/orders', {
        host: 'localhost',
        cookies: { admin_sid: 'bad.token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(401)
    })

    it('returns 403 JSON when token is valid but scope is insufficient', async () => {
      mockVerifyToken.mockResolvedValue({
        adminId: 'admin-002',
        username: 'bob',
        role: 'staff',
        scopes: ['dashboard'],
      })
      mockGetScopeForPath.mockReturnValue('orders')
      mockHasScope.mockReturnValue(false)

      const req = makeNextRequest('http://localhost/api/admin/orders', {
        host: 'localhost',
        cookies: { admin_sid: 'scoped.token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(403)
      const body = await res.json()
      expect(body.error).toMatch(/permission/i)
    })

    it('passes through public admin auth path (email-OTP) with rate limiting only (no auth)', async () => {
      const req = makeNextRequest('http://localhost/api/admin/auth/email-otp/start', {
        host: 'localhost',
      })
      const res = await middleware(req)
      // Public auth path — must NOT be 401
      expect(res.status).not.toBe(401)
      expect(mockApplyRateLimit).toHaveBeenCalled()
    })

    it('returns rate-limit response when applyRateLimit fires', async () => {
      const limitedRes = NextResponse.json({ error: 'Too many requests' }, { status: 429 })
      mockApplyRateLimit.mockResolvedValue(limitedRes)

      const req = makeNextRequest('http://localhost/api/admin/auth/email-otp/start', {
        host: 'localhost',
      })
      const res = await middleware(req)
      expect(res.status).toBe(429)
    })
  })

  // -------------------------------------------------------------------------
  // Business subdomain
  // -------------------------------------------------------------------------
  describe('business subdomain', () => {
    it('redirects to /signin when no token on a protected path', async () => {
      const req = makeNextRequest('https://business.jeffistores.in/products', {
        host: 'business.jeffistores.in',
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/signin')
    })

    it('rewrites to /business/* when token is valid and approved', async () => {
      const token = await mintBusinessJwt({ approvalStatus: 'approved' })

      const req = makeNextRequest('https://business.jeffistores.in/products', {
        host: 'business.jeffistores.in',
        cookies: { business_sid: token },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(401)
    })

    it('redirects to /pending when approvalStatus is pending', async () => {
      const token = await mintBusinessJwt({ approvalStatus: 'pending' })

      const req = makeNextRequest('https://business.jeffistores.in/products', {
        host: 'business.jeffistores.in',
        cookies: { business_sid: token },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/pending')
    })

    it('does not call verifyToken for the public /signin path', async () => {
      const req = makeNextRequest('https://business.jeffistores.in/signin', {
        host: 'business.jeffistores.in',
      })
      await middleware(req)
      expect(mockVerifyToken).not.toHaveBeenCalled()
    })

    it('passes through /api/* on business subdomain without auth', async () => {
      const req = makeNextRequest('https://business.jeffistores.in/api/products', {
        host: 'business.jeffistores.in',
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(401)
      expect(res.status).not.toBe(307)
    })
  })

  // -------------------------------------------------------------------------
  // General paths — security headers
  // -------------------------------------------------------------------------
  describe('general paths', () => {
    it('adds security headers on a normal page request', async () => {
      const req = makeNextRequest('http://localhost/', { host: 'localhost' })
      const res = await middleware(req)
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
      expect(res.headers.get('x-frame-options')).toBe('DENY')
    })

    it('sends the addresses old themes link to on to their pages, for good', async () => {
      const at = async (url: string) => {
        const res = await middleware(makeNextRequest(url))
        return [res.status, res.headers.get('location')]
      }
      expect(await at('http://localhost/offers?utm_source=mail')).toEqual([308, 'http://localhost/products?onSale=1&utm_source=mail'])
      expect(await at('http://localhost/policies/shipping')).toEqual([308, 'http://localhost/legal/shipping-policy'])
      expect(await at('http://localhost/policies/returns')).toEqual([308, 'http://localhost/return-policy'])
      expect((await at('http://localhost/products?onSale=1'))[1]).toBeNull()
      expect((await at('http://admin.localhost/offers'))[1]).not.toContain('/products')
    })
  })

  // -------------------------------------------------------------------------
  // /business/* paths on non-subdomain host
  // -------------------------------------------------------------------------
  describe('/business/* paths on main domain', () => {
    it('redirects to /business/signin when no token present on /business/cart', async () => {
      const req = makeNextRequest('http://localhost/business/cart', {
        headers: { 'x-forwarded-host': 'localhost' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/business/signin')
    })

    it('redirects to /business/signin when token is invalid on /business/products', async () => {
      mockVerifyBusinessToken.mockResolvedValue(null)
      const req = makeNextRequest('http://localhost/business/products', {
        headers: { 'x-forwarded-host': 'localhost' },
        cookies: { business_sid: 'bad-token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/business/signin')
    })

    it('redirects to /business/pending when approvalStatus is pending', async () => {
      const token = await mintBusinessJwt({ approvalStatus: 'pending' })
      const req = makeNextRequest('http://localhost/business/products', {
        headers: { 'x-forwarded-host': 'localhost' },
        cookies: { business_sid: token },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/business/pending')
    })

    it('passes through /business/signin without auth check', async () => {
      const req = makeNextRequest('http://localhost/business/signin', {
        headers: { 'x-forwarded-host': 'localhost' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(mockVerifyToken).not.toHaveBeenCalled()
    })

    it('passes through /business/signup without auth check', async () => {
      const req = makeNextRequest('http://localhost/business/signup', {
        headers: { 'x-forwarded-host': 'localhost' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(mockVerifyToken).not.toHaveBeenCalled()
    })
  })

  // -------------------------------------------------------------------------
  // /forms/* redirect to forms.jeffistores.in
  // -------------------------------------------------------------------------
  describe('/forms/* redirect', () => {
    it('redirects /forms/abc to https://forms.jeffistores.in/abc with 301', async () => {
      const req = makeNextRequest('http://localhost/forms/my-form', {
        headers: { 'x-forwarded-host': 'localhost' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(301)
      const loc = res.headers.get('location') ?? ''
      expect(loc).toContain('forms.jeffistores.in')
      expect(loc).toContain('my-form')
    })

    it('strips the /forms/ prefix in the redirect target', async () => {
      const req = makeNextRequest('http://localhost/forms/quote-request', {
        headers: { 'x-forwarded-host': 'localhost' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(301)
      const loc = res.headers.get('location') ?? ''
      expect(loc).not.toContain('/forms/')
      expect(loc).toContain('quote-request')
    })
  })

  // -------------------------------------------------------------------------
  // /admin/* is refused off the admin host, locally as in production
  // -------------------------------------------------------------------------
  describe('/admin/* on localhost', () => {
    it('refuses /admin/* on localhost like production: the panel lives only on admin.localhost', async () => {
      for (const path of ['/admin/wallet', '/admin/login', '/admin']) {
        const req = makeNextRequest(`http://localhost:3000${path}`, { headers: { 'x-forwarded-host': 'localhost:3000' } })
        const res = await middleware(req)
        expect(res.status).toBe(403)
      }
      expect(mockVerifyToken).not.toHaveBeenCalled()
    })

    it('sends a signed-out visitor on admin.localhost to its login', async () => {
      const req = makeNextRequest('http://admin.localhost:3000/dashboard', {
        headers: { 'x-forwarded-host': 'admin.localhost:3000' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      const loc = res.headers.get('location') ?? ''
      expect(loc).toContain('admin.localhost:3000/login')
    })

    it('passes through with valid token on admin.localhost/orders', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)
      const req = makeNextRequest('http://admin.localhost:3000/orders', {
        headers: { 'x-forwarded-host': 'admin.localhost:3000' },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(403)
      expect(forwardedRequestHeader(res, 'x-user-id')).toBe('admin-001')
    })

    it('returns 403 on /admin/* from a non-admin, non-localhost host', async () => {
      const req = makeNextRequest('https://jeffistores.in/admin/dashboard', {
        headers: { 'x-forwarded-host': 'jeffistores.in' },
        cookies: { admin_sid: 'some-token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(403)
    })
  })

  // -------------------------------------------------------------------------
  // Certificate CN mismatch on admin API path
  // -------------------------------------------------------------------------
  describe('certificate CN mismatch', () => {
    it('returns 403 when cert CN does not match the token-bound cert CN', async () => {
      mockVerifyToken.mockResolvedValue({
        ...ADMIN_PAYLOAD,
        authCertCN: 'alice',
      })
      const req = makeNextRequest('http://localhost/api/admin/orders', {
        headers: {
          'x-forwarded-host': 'localhost',
          'x-client-cert-cn': 'bob',
        },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(403)
      const body = await res.json()
      expect(body.error).toMatch(/certificate/i)
    })

    it('passes through when cert CN matches the token-bound cert CN', async () => {
      mockVerifyToken.mockResolvedValue({
        ...ADMIN_PAYLOAD,
        authCertCN: 'alice',
      })
      const req = makeNextRequest('http://localhost/api/admin/orders', {
        headers: {
          'x-forwarded-host': 'localhost',
          'x-client-cert-cn': 'alice',
        },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(403)
    })

    it('ignores cert CN check when cert CN contains spaces (proxy header)', async () => {
      mockVerifyToken.mockResolvedValue({ ...ADMIN_PAYLOAD, username: 'alice' })
      const req = makeNextRequest('http://localhost/api/admin/orders', {
        headers: {
          'x-forwarded-host': 'localhost',
          'x-client-cert-cn': 'Jeffi Stores CA',
        },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      // CN with spaces is treated as non-client cert — no mismatch rejection
      expect(res.status).not.toBe(403)
    })
  })

  // -------------------------------------------------------------------------
  // forms / quotation / invoice / purchaseorder subdomains
  // -------------------------------------------------------------------------
  describe('forms subdomain rewrite', () => {
    it('rewrites forms.jeffistores.in/some-form to /forms/some-form', async () => {
      const req = makeNextRequest('https://forms.jeffistores.in/some-form', {
        headers: { 'x-forwarded-host': 'forms.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })

    it('passes API paths through on forms subdomain', async () => {
      const req = makeNextRequest('https://forms.jeffistores.in/api/products', {
        headers: { 'x-forwarded-host': 'forms.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
    })
  })

  describe('quotation subdomain rewrite', () => {
    it('rewrites quotation subdomain path to /quotation/*', async () => {
      const req = makeNextRequest('https://quotation.jeffistores.in/view/123', {
        headers: { 'x-forwarded-host': 'quotation.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })
  })

  describe('invoice subdomain rewrite', () => {
    it('rewrites invoice subdomain path to /invoice/*', async () => {
      const req = makeNextRequest('https://invoice.jeffistores.in/view/INV-001', {
        headers: { 'x-forwarded-host': 'invoice.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })
  })

  describe('purchaseorder subdomain rewrite', () => {
    it('rewrites purchaseorder subdomain path to /purchaseorder/*', async () => {
      const req = makeNextRequest('https://purchaseorder.jeffistores.in/view/PO-001', {
        headers: { 'x-forwarded-host': 'purchaseorder.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })

    it('rewrites purchaseorder root / to /purchaseorder (empty slug)', async () => {
      const req = makeNextRequest('https://purchaseorder.jeffistores.in/', {
        headers: { 'x-forwarded-host': 'purchaseorder.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })

    it('passes API paths through on purchaseorder subdomain', async () => {
      const req = makeNextRequest('https://purchaseorder.jeffistores.in/api/some-endpoint', {
        headers: { 'x-forwarded-host': 'purchaseorder.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
    })
  })

  // -------------------------------------------------------------------------
  // forms subdomain — root path and API pass-through
  // -------------------------------------------------------------------------
  describe('forms subdomain — additional branches', () => {
    it('rewrites forms root / to /forms (empty slug)', async () => {
      const req = makeNextRequest('https://forms.jeffistores.in/', {
        headers: { 'x-forwarded-host': 'forms.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })
  })

  // -------------------------------------------------------------------------
  // quotation subdomain — API pass-through and root path
  // -------------------------------------------------------------------------
  describe('quotation subdomain — additional branches', () => {
    it('passes API paths through on quotation subdomain', async () => {
      const req = makeNextRequest('https://quotation.jeffistores.in/api/some-endpoint', {
        headers: { 'x-forwarded-host': 'quotation.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
    })

    it('rewrites quotation root / to /quotation (empty slug)', async () => {
      const req = makeNextRequest('https://quotation.jeffistores.in/', {
        headers: { 'x-forwarded-host': 'quotation.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })
  })

  // -------------------------------------------------------------------------
  // invoice subdomain — API pass-through and root path
  // -------------------------------------------------------------------------
  describe('invoice subdomain — additional branches', () => {
    it('passes API paths through on invoice subdomain', async () => {
      const req = makeNextRequest('https://invoice.jeffistores.in/api/some-endpoint', {
        headers: { 'x-forwarded-host': 'invoice.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
    })

    it('rewrites invoice root / to /invoice (empty slug)', async () => {
      const req = makeNextRequest('https://invoice.jeffistores.in/', {
        headers: { 'x-forwarded-host': 'invoice.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
      expect(res.status).not.toBe(301)
    })
  })

  // -------------------------------------------------------------------------
  // business subdomain — invalid token and rejected status
  // -------------------------------------------------------------------------
  describe('business subdomain — additional branches', () => {
    it('redirects and clears cookie when token is invalid on business subdomain', async () => {
      mockVerifyBusinessToken.mockResolvedValue(null)

      const req = makeNextRequest('https://business.jeffistores.in/products', {
        headers: { 'x-forwarded-host': 'business.jeffistores.in' },
        cookies: { business_sid: 'bad-token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/signin')
    })

    it('redirects to /signin?rejected=1 when approvalStatus is rejected on business subdomain', async () => {
      await mintBusinessJwt({ approvalStatus: 'rejected' })

      const req = makeNextRequest('https://business.jeffistores.in/products', {
        headers: { 'x-forwarded-host': 'business.jeffistores.in' },
        cookies: { business_sid: 'biz-session-id' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('rejected=1')
    })

    it('rewrites business subdomain root / to /business (empty slug)', async () => {
      const token = await mintBusinessJwt({ approvalStatus: 'approved' })

      const req = makeNextRequest('https://business.jeffistores.in/', {
        headers: { 'x-forwarded-host': 'business.jeffistores.in' },
        cookies: { business_sid: token },
      })
      const res = await middleware(req)
      // root is public, no redirect
      expect(res.status).not.toBe(307)
    })
  })

  // -------------------------------------------------------------------------
  // /business/* paths on main domain — rejected status
  // -------------------------------------------------------------------------
  describe('/business/* paths on main domain — rejected status', () => {
    it('redirects to /business/signin?rejected=1 when approvalStatus is rejected', async () => {
      const token = await mintBusinessJwt({ approvalStatus: 'rejected' })
      const req = makeNextRequest('http://localhost/business/products', {
        headers: { 'x-forwarded-host': 'localhost' },
        cookies: { business_sid: token },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('rejected=1')
    })
  })

  // -------------------------------------------------------------------------
  // admin subdomain — non-admin-API, non-admin-path branches
  // -------------------------------------------------------------------------
  describe('admin subdomain — non-admin-path branches', () => {
    it('passes non-admin API paths through on admin subdomain without auth', async () => {
      const req = makeNextRequest('https://admin.jeffistores.in/api/products', {
        headers: { 'x-forwarded-host': 'admin.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(401)
      expect(res.status).not.toBe(307)
    })

    it('redirects business/* paths on admin subdomain to business subdomain', async () => {
      const req = makeNextRequest('https://admin.jeffistores.in/business/signin', {
        headers: { 'x-forwarded-host': 'admin.jeffistores.in' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      const loc = res.headers.get('location') ?? ''
      expect(loc).toContain('business.')
    })

    it('rewrites admin subdomain path to /admin/* when token is valid (x-pathname set)', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)

      const req = makeNextRequest('https://admin.jeffistores.in/products', {
        headers: { 'x-forwarded-host': 'admin.jeffistores.in' },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(forwardedRequestHeader(res, 'x-user-id')).toBe('admin-001')
    })

    it('redirects to /login and clears cookie when admin token is invalid on subdomain', async () => {
      mockVerifyToken.mockResolvedValue(null)

      const req = makeNextRequest('https://admin.jeffistores.in/products', {
        headers: { 'x-forwarded-host': 'admin.jeffistores.in' },
        cookies: { admin_sid: 'invalid-token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toContain('/login')
    })

    it('blocks mobile UA from admin write paths on subdomain and redirects to parent', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)

      const req = makeNextRequest('https://admin.jeffistores.in/products/edit/abc', {
        headers: {
          'x-forwarded-host': 'admin.jeffistores.in',
          'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) Mobile/15E148',
        },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      const loc = res.headers.get('location') ?? ''
      expect(loc).toContain('desktop_required=1')
    })
  })

  // -------------------------------------------------------------------------
  // Mobile UA — admin write path block on /admin/* direct paths
  // -------------------------------------------------------------------------
  describe('mobile UA write path block on admin.localhost', () => {
    it('blocks mobile UA from /admin/products/edit/* and redirects with desktop_required', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)

      const req = makeNextRequest('http://admin.localhost:3000/products/edit/abc', {
        headers: {
          'x-forwarded-host': 'admin.localhost:3000',
          'user-agent': 'Mozilla/5.0 (Android 12; Mobile) AppleWebKit/537.36',
        },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      const loc = res.headers.get('location') ?? ''
      expect(loc).toContain('desktop_required=1')
      expect(loc).toContain('/products')
    })

    it('does NOT block desktop UA from /admin/products/edit/*', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)

      const req = makeNextRequest('http://admin.localhost:3000/products/edit/abc', {
        headers: {
          'x-forwarded-host': 'admin.localhost:3000',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
    })

    it('does NOT block mobile UA from /admin/orders/* (orders are exempt)', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)

      const req = makeNextRequest('http://admin.localhost:3000/orders/edit/123', {
        headers: {
          'x-forwarded-host': 'admin.localhost:3000',
          'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0) Mobile/15E148',
        },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      // orders are not in isAdminWritePath pattern, so it passes through
      expect(res.status).not.toBe(307)
    })
  })

  // -------------------------------------------------------------------------
  // isMobileUA — null UA
  // -------------------------------------------------------------------------
  describe('isMobileUA null user-agent', () => {
    it('does not redirect when user-agent header is absent on an admin write path', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)

      // No user-agent header → isMobileUA returns false → no mobile redirect
      const req = makeNextRequest('http://localhost/admin/products/edit/abc', {
        headers: { 'x-forwarded-host': 'localhost' },
        cookies: { admin_sid: 'valid-token' },
      })
      const res = await middleware(req)
      expect(res.status).not.toBe(307)
    })
  })

  // -------------------------------------------------------------------------
  // Admin principal gate (ADMIN_PRINCIPAL_GATE)
  // -------------------------------------------------------------------------
  describe('admin principal gate', () => {
    const PLATFORM = 'https://admin.jeffistores.in'
    const platformReq = (path: string, headers: Record<string, string> = {}, cookies?: Record<string, string>) =>
      makeNextRequest(`${PLATFORM}${path}`, { headers: { 'x-forwarded-host': 'admin.jeffistores.in', ...headers }, cookies })
    const SA_ROW = { id: 'sa-1', name: 'feed-bot', allowed_scopes: ['products:read'], admin_id: 'shadow-1' }
    let warn: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
      vi.unstubAllEnvs()
      warn.mockRestore()
    })

    it('enforce: a cert serial with no session or service account is 401 (it used to pass)', async () => {
      vi.stubEnv('ADMIN_PRINCIPAL_GATE', 'enforce')
      const res = await middleware(platformReq('/api/admin/orders', { 'x-client-cert-serial': '0AB1' }))
      expect(res.status).toBe(401)
    })

    it('log (default): the same call still passes, and the would-be denial is logged', async () => {
      vi.stubEnv('ADMIN_PRINCIPAL_GATE_SAMPLE', '1')
      const res = await middleware(platformReq('/api/admin/orders', { 'x-client-cert-serial': '0AB1' }))
      expect(res.status).not.toBe(401)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('would deny'))
    })

    it('a non-administrator session gets 403 on /api/admin/ecom', async () => {
      mockVerifyToken.mockResolvedValue({ ...ADMIN_PAYLOAD, role: 'super_admin' })
      const res = await middleware(makeNextRequest('http://localhost/api/admin/ecom/kyc/t1/approve', { cookies: { admin_sid: 'sid' } }))
      expect(res.status).toBe(403)
    })

    it('enforce: a service account is held to its scopes', async () => {
      vi.stubEnv('ADMIN_PRINCIPAL_GATE', 'enforce')
      mockQueryOne.mockResolvedValue(SA_ROW)
      mockGetScopeForPath.mockImplementation((p: string) => (p.startsWith('/api/admin/orders') ? 'orders:read' : 'products:read'))
      mockHasScope.mockImplementation((_r: string, scopes: string[], s: string) => scopes.includes(s))
      const out = await middleware(platformReq('/api/admin/orders', { 'x-client-cert-serial': '0AB1' }))
      expect(out.status).toBe(403)
      const ok = await middleware(platformReq('/api/admin/products', { 'x-client-cert-serial': '0AB1' }))
      expect(ok.status).toBe(200)
      expect(forwardedRequestHeader(ok, 'x-admin-principal')).toBe('service_account')
    })

    it('enforce: a service account never reaches the deny-listed routes', async () => {
      vi.stubEnv('ADMIN_PRINCIPAL_GATE', 'enforce')
      mockQueryOne.mockResolvedValue({ ...SA_ROW, allowed_scopes: ['settings:write'] })
      const res = await middleware(platformReq('/api/admin/users', { 'x-client-cert-serial': '0AB1' }))
      expect(res.status).toBe(403)
    })

    it('a bearer session is accepted without a cookie', async () => {
      mockVerifyToken.mockResolvedValue(ADMIN_PAYLOAD)
      const res = await middleware(makeNextRequest('http://localhost/api/admin/orders', { headers: { authorization: 'Bearer ' + 'a'.repeat(64) } }))
      expect(res.status).toBe(200)
    })

    it('the cron fan-out bearer reaches the feed syncs (GET only), and nothing else', async () => {
      vi.stubEnv('CRON_SECRET', 'cron-s3cret')
      const cron = (path: string, method = 'GET', secret = 'cron-s3cret') =>
        middleware(new NextRequest(`http://localhost${path}`, { method, headers: { authorization: `Bearer ${secret}` } }))
      expect((await cron('/api/admin/merchant/sync')).status).toBe(200)
      expect((await cron('/api/admin/merchant/amazon/sync')).status).toBe(200)
      expect((await cron('/api/admin/merchant/sync', 'POST')).status).toBe(401)
      expect((await cron('/api/admin/merchant/sync', 'GET', 'wrong')).status).toBe(401)
      expect((await cron('/api/admin/orders')).status).toBe(401)
    })

    it('an extension token cannot mint another token', async () => {
      mockVerifyExtensionToken.mockResolvedValue({ adminId: 'ext-1', role: 'admin', scopes: [] })
      const res = await middleware(makeNextRequest('http://localhost/api/admin/token/generate', { headers: { authorization: 'Bearer eyJext' } }))
      expect(res.status).toBe(403)
    })

    it('enforce: store routes on the admin host apply the scope gate to a service account', async () => {
      vi.stubEnv('ADMIN_PRINCIPAL_GATE', 'enforce')
      mockQueryOne.mockResolvedValue(SA_ROW)
      mockGetScopeForPath.mockReturnValue('brands:read')
      mockHasScope.mockReturnValue(false)
      const res = await middleware(platformReq('/api/brands', { 'x-client-cert-serial': '0AB1' }))
      expect(res.status).toBe(403)
    })

    it('log: store routes on the admin host only log for a service account', async () => {
      vi.stubEnv('ADMIN_PRINCIPAL_GATE_SAMPLE', '1')
      mockQueryOne.mockResolvedValue(SA_ROW)
      mockGetScopeForPath.mockReturnValue('brands:read')
      mockHasScope.mockReturnValue(false)
      const res = await middleware(platformReq('/api/brands', { 'x-client-cert-serial': '0AB1' }))
      expect(res.status).toBe(200)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('would deny'))
    })
  })

  // -------------------------------------------------------------------------
  // buildRedirectUrl — x-forwarded-proto / x-forwarded-host usage
  // -------------------------------------------------------------------------
  describe('buildRedirectUrl — forwarded headers', () => {
    it('uses x-forwarded-host and x-forwarded-proto when building redirect URL', async () => {
      // No token — triggers redirect to /login. The redirect URL should use the forwarded host/proto.
      const req = makeNextRequest('http://localhost/dashboard', {
        headers: {
          'x-forwarded-host': 'admin.jeffistores.in',
          'x-forwarded-proto': 'https',
        },
      })
      const res = await middleware(req)
      expect(res.status).toBe(307)
      const loc = res.headers.get('location') ?? ''
      expect(loc).toContain('admin.jeffistores.in')
    })
  })
})

describe('controller host', () => {
  const at = (ago: number) => new Date(Date.now() - ago).toISOString()
  const member = (over: Record<string, unknown> = {}) => ({
    sid: 'sid',
    sessionId: 'sess-1',
    userId: 'cu-1',
    email: 'dev@jeffi.test',
    name: 'Dev',
    role: 'administrator',
    methods: ['passkey'],
    stepUpAt: at(0),
    certCN: null,
    certSerial: null,
    createdAt: at(0),
    expiresAt: at(-3_600_000),
    deadlineAt: at(-3_600_000),
    ...over,
  })
  const page = (path = '/tenants', cookie = 'controller_sid') => makeNextRequest(`https://controller.jeffistores.in${path}`, { cookies: { [cookie]: 'sid' } })
  const call = (path: string, method = 'POST') => {
    const r = new NextRequest(`https://controller.jeffistores.in${path}`, { method })
    r.cookies.set('controller_sid', 'sid')
    return r
  }

  beforeEach(() => {
    mockVerifyToken.mockReset()
    mockControllerSession.mockReset()
    mockControllerSession.mockResolvedValue(null)
    mockQueryOne.mockReset()
    mockQueryOne.mockResolvedValue(null)
  })

  it('sends a visitor without a session to its own sign-in page, back to the page', async () => {
    const res = await middleware(makeNextRequest('https://controller.jeffistores.in/tenants?tab=list'))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('https://controller.jeffistores.in/login?next=' + encodeURIComponent('/tenants?tab=list'))
  })

  it('serves a controller member from /controller with their role', async () => {
    mockControllerSession.mockResolvedValue(member({ role: 'developer' }))
    const res = await middleware(page('/instances'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/controller/instances')
    expect(forwardedRequestHeader(res, 'x-user-role')).toBe('administrator')
    expect(forwardedRequestHeader(res, 'x-controller-role')).toBe('developer')
    expect(forwardedRequestHeader(res, 'x-user-id')).toBe('cu-1')
    expect(mockControllerSession.mock.calls[0][0]).toBe('sid')
  })

  it('never reads the admin panel cookie or an admin session', async () => {
    mockVerifyToken.mockResolvedValue({ ...ADMIN_PAYLOAD, role: 'administrator', email: 'admin@jeffistores.in', tenantId: null })
    const res = await middleware(page('/tenants', 'admin_sid'))
    expect(res.status).toBe(307)
    expect(mockVerifyToken).not.toHaveBeenCalled()
    expect((await middleware(page('/api/admin/ecom/customers/overview', 'admin_sid'))).status).toBe(401)
  })

  it('shows the no-access page for a page outside the role', async () => {
    mockControllerSession.mockResolvedValue(member({ role: 'developer' }))
    const res = await middleware(page('/billing?x=1'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/controller/no-access')
    expect(res.headers.get('x-middleware-rewrite')).not.toContain('x=1')
  })

  it('refuses admin-API calls outside the role, even in log mode', async () => {
    mockControllerSession.mockResolvedValue(member({ role: 'developer' }))
    expect((await middleware(page('/api/admin/ecom/customers/overview'))).status).not.toBe(403)
    expect((await middleware(page('/api/admin/ecom/billing/overview'))).status).toBe(403)
    mockControllerSession.mockResolvedValue(member({ role: 'viewer' }))
    const write = new NextRequest('https://controller.jeffistores.in/api/admin/ecom/kyc/t1/approve', { method: 'POST', headers: { 'x-client-cert-serial': '0AB1' } })
    write.cookies.set('controller_sid', 'sid')
    expect((await middleware(write)).status).toBe(403)
  })

  it('asks for a fresh step-up before a change, not before a read', async () => {
    mockControllerSession.mockResolvedValue(member({ stepUpAt: at(60 * 60_000) }))
    mockQueryOne.mockResolvedValue({ passkeys: 1, totp: false })
    const res = await middleware(call('/api/admin/ecom/kyc/t1/approve'))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ step_up_required: true, methods: ['passkey'] })
    expect((await middleware(page('/api/admin/ecom/customers/overview'))).status).not.toBe(403)

    mockControllerSession.mockResolvedValue(member({ stepUpAt: at(60_000) }))
    expect((await middleware(call('/api/admin/ecom/kyc/t1/approve'))).status).not.toBe(403)
  })

  it('gates the controller API by role and step-up', async () => {
    expect((await middleware(call('/api/controller/team/members', 'GET'))).status).toBe(401)
    mockControllerSession.mockResolvedValue(member({ role: 'viewer' }))
    expect((await middleware(call('/api/controller/team/members', 'GET'))).status).toBe(403)
    expect((await middleware(call('/api/controller/profile', 'GET'))).status).not.toBe(403)
    mockControllerSession.mockResolvedValue(member({ role: 'manager', stepUpAt: null }))
    expect((await middleware(call('/api/controller/team/members', 'GET'))).status).not.toBe(403)
    expect((await middleware(call('/api/controller/team/members'))).status).toBe(403)
  })

  it('binds a session to the certificate serial it signed in with (leading zeros ignored)', async () => {
    mockControllerSession.mockResolvedValue(member({ certSerial: 'ab1' }))
    const withSerial = (serial: string, path = '/instances', method = 'GET') => {
      const r = new NextRequest(`https://controller.jeffistores.in${path}`, { method, headers: { 'x-client-cert-serial': serial } })
      r.cookies.set('controller_sid', 'sid')
      return r
    }
    // Same certificate, printed with a leading zero: still the session.
    expect((await middleware(withSerial('00AB1'))).headers.get('x-middleware-rewrite')).toContain('/controller/instances')
    // A different certificate (e.g. a re-issued one): back to sign-in, and the API refuses.
    const page = await middleware(withSerial('cd2'))
    expect(page.status).toBe(307)
    expect(page.headers.get('location')).toContain('/login')
    // On the controller API the mismatched session doesn't count at all: sign in again.
    const api = await middleware(withSerial('cd2', '/api/controller/profile'))
    expect(api.status).toBe(401)
    // A session from before serials were recorded keeps working; no certificate presented is not a mismatch here.
    mockControllerSession.mockResolvedValue(member({ certSerial: null }))
    expect((await middleware(withSerial('cd2'))).headers.get('x-middleware-rewrite')).toContain('/controller/instances')
  })

  it('serves its own sign-in page, and sends a signed-in member home', async () => {
    const res = await middleware(makeNextRequest('https://controller.jeffistores.in/login?next=%2Ftenants'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/controller-login?next=%2Ftenants')

    mockControllerSession.mockResolvedValue(member())
    const signedIn = await middleware(page('/login'))
    expect(signedIn.status).toBe(307)
    expect(signedIn.headers.get('location')).toBe('https://controller.jeffistores.in/')
  })

  it('rate-limits its sign-in API', async () => {
    mockApplyRateLimit.mockResolvedValueOnce(NextResponse.json({ error: 'slow down' }, { status: 429 }))
    const res = await middleware(new NextRequest('https://controller.jeffistores.in/api/controller/auth/email-start', { method: 'POST' }))
    expect(res.status).toBe(429)
  })
})

describe('img host short links', () => {
  it('rewrites /<code> and /JEFFIS/<code> to the redirect route, flagging SMS links', async () => {
    const wa = await middleware(makeNextRequest('https://img.jeffistores.in/Ab3dE9xY'))
    expect(wa.headers.get('x-middleware-rewrite')).toMatch(/\/api\/s\/Ab3dE9xY$/)
    expect(forwardedRequestHeader(wa, 'x-jeffi-sms-link')).toBeNull()
    const sms = await middleware(makeNextRequest('https://img.jeffistores.in/JEFFIS/Ab3dE9xY'))
    expect(sms.headers.get('x-middleware-rewrite')).toMatch(/\/api\/s\/Ab3dE9xY$/)
    expect(forwardedRequestHeader(sms, 'x-jeffi-sms-link')).toBe('1')
  })

  it('sends the bare JEFFIS prefix to the platform site, and 404s anything else', async () => {
    const bare = await middleware(makeNextRequest('https://img.jeffistores.in/JEFFIS'))
    expect(bare.status).toBe(307)
    expect(bare.headers.get('location')).toBe('https://jeffistores.in/')
    expect((await middleware(makeNextRequest('https://img.jeffistores.in/JEFFIS/a!b'))).status).toBe(404)
  })
})

describe('origin lock', () => {
  const KEYS = ['EDGE_ORIGIN_ENFORCE', 'EDGE_ORIGIN_SECRET', 'EDGE_FRONTED_HOSTS'] as const
  const saved = Object.fromEntries(KEYS.map(k => [k, process.env[k]]))
  // The test env strips the host header, so the fronted host arrives as x-forwarded-host.
  const through = { 'x-forwarded-host': 'jeffistores.in', 'x-forwarded-for': '203.0.113.7' }
  beforeEach(() => {
    for (const k of KEYS) delete process.env[k]
    process.env.EDGE_ORIGIN_ENFORCE = '1'
    process.env.EDGE_ORIGIN_SECRET = 's3cret-edge-value'
  })
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  it('answers 403 text/plain no-store when a fronted host skipped the edge', async () => {
    const res = await middleware(makeNextRequest('https://jeffistores.in/products', { headers: through }))
    expect(res.status).toBe(403)
    expect(res.headers.get('content-type')).toContain('text/plain')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('lets a request with the edge secret, an in-cluster call and a flag-off request through', async () => {
    const ok = await middleware(makeNextRequest('https://jeffistores.in/products', { headers: { ...through, 'x-jeffi-edge': 's3cret-edge-value' } }))
    expect(ok.status).not.toBe(403)
    const inCluster = await middleware(makeNextRequest('https://jeffistores.in/products', { headers: { 'x-forwarded-host': 'jeffistores.in' } }))
    expect(inCluster.status).not.toBe(403)
    delete process.env.EDGE_ORIGIN_ENFORCE
    const off = await middleware(makeNextRequest('https://jeffistores.in/products', { headers: through }))
    expect(off.status).not.toBe(403)
  })
})
