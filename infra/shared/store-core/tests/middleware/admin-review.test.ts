import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockVerifyToken } = vi.hoisted(() => ({ mockVerifyToken: vi.fn() }))

vi.mock('@/lib/auth/jwt', () => ({
  verifyToken: mockVerifyToken,
  verifyBusinessToken: vi.fn().mockResolvedValue(null),
  verifyExtensionToken: vi.fn().mockResolvedValue(null),
  authenticateAdmin: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/shared/rate-limit', () => ({ applyRateLimit: vi.fn().mockResolvedValue(null) }))

import { middleware } from '@/middleware'

const request = (path: string, method = 'GET', headers: Record<string, string> = {}) => {
  const req = new NextRequest(`https://admin.jeffistores.in${path}`, { method, headers })
  req.cookies.set('admin_sid', 'opaque')
  return req
}
const session = { adminId: 'a1', username: 'r', role: 'moderator', scopes: ['social:read'] }

describe('middleware with a review session', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_REVIEW_LOGIN_EMAIL', 'reviewer@example.com')
    vi.stubEnv('ADMIN_REVIEW_LOGIN_CODE', '111111')
    vi.stubEnv('SERVICE_TENANT_SLUG', '')
    mockVerifyToken.mockReset().mockResolvedValue({ ...session, review: true })
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each(['/api/admin/orders', '/api/admin/customers', '/api/orders', '/api/admin/audit/mail-log'])('refuses %s', async path => {
    const res = await middleware(request(path))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
  })

  it('refuses a server action on any page, the sign-in page included', async () => {
    for (const path of ['/social-posts', '/login']) {
      expect((await middleware(request(path, 'POST'))).status).toBe(403)
    }
  })

  it('sends a page outside the review set to the review home', async () => {
    const res = await middleware(request('/dashboard'))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toContain('/social-posts')
  })

  it('leaves an ordinary session alone', async () => {
    mockVerifyToken.mockResolvedValue({ ...session, role: 'super_admin', scopes: ['dashboard:read'] })
    const res = await middleware(request('/dashboard'))
    expect(res.status).not.toBe(307)
    expect(res.status).not.toBe(403)
  })
})
