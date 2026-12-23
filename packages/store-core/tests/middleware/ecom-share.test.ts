import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({
  verifyToken: vi.fn(),
  verifyBusinessToken: vi.fn(),
  authenticateAdmin: vi.fn(),
}))
vi.mock('@/lib/shared/rate-limit', () => ({ applyRateLimit: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/tenant-registry', async () => {
  const actual = await vi.importActual<typeof import('@/lib/tenant-registry')>('@/lib/tenant-registry')
  return { ...actual, resolveTenantFromHost: vi.fn().mockResolvedValue(null) }
})
const { mockGate } = vi.hoisted(() => ({ mockGate: vi.fn() }))
vi.mock('@/lib/auth/session-binding-gate', () => ({ bindingGate: mockGate }))

import { middleware } from '@/middleware'

function req(host: string, path: string) {
  return new NextRequest(`https://${host}${path}`, { headers: new Headers({ 'x-forwarded-host': host }) })
}

beforeEach(() => {
  mockGate.mockReset().mockReturnValue(null)
})

describe('ecom share cards', () => {
  it('/share/<card>.png on the ecom host reaches the card route', async () => {
    const res = await middleware(req('ecom.jeffistores.in', '/share/home.png'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ecom/share/home.png')
  })

  it('the brand mark is rewritten too', async () => {
    const res = await middleware(req('ecom.jeffistores.in', '/share/logo.png'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ecom/share/logo.png')
  })

  it('other ecom pictures stay plain files', async () => {
    const res = await middleware(req('ecom.jeffistores.in', '/screenshots/a.png'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })

  it('a /share/ picture on another host stays a plain file', async () => {
    const res = await middleware(req('jeffistores.in', '/share/home.png'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
})
