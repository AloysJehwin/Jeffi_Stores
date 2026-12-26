import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ verifyToken: vi.fn(), verifyBusinessToken: vi.fn(), authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/rate-limit', () => ({ applyRateLimit: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/tenant-registry', async () => ({ ...(await vi.importActual<object>('@/lib/tenant-registry')), resolveTenantFromHost: vi.fn().mockResolvedValue(null) }))

import { middleware } from '@controller/middleware'
import { COUPON_COOKIE } from '@controller/lib/platform-coupons/link'

const open = async (path: string, host = 'ecom.jeffistores.in') => {
  const res = (await middleware(new NextRequest(`https://${host}${path}`, { headers: { host } })))!
  return { res, kept: res.cookies.get(COUPON_COOKIE) }
}

describe('a coupon’s link', () => {
  it('keeps the code for 30 days, on the way to the page it was opened with', async () => {
    const { res, kept } = await open('/?coupon=start50')
    expect(kept).toMatchObject({ value: 'START50', httpOnly: true, sameSite: 'lax', path: '/', maxAge: 30 * 86_400 })
    expect(res.headers.get('x-middleware-rewrite')).toContain('/ecom?coupon=start50')
    // The page itself reads it in this very answer.
    expect(res.headers.get('x-middleware-set-cookie')).toContain(`${COUPON_COOKIE}=START50`)
    expect((await open('/pricing?utm_source=mail&coupon=START50')).kept?.value).toBe('START50')
  })

  it('keeps it on a page that sends the visitor on at once', async () => {
    const { res, kept } = await open('/dashboard?coupon=START50')
    expect(res.headers.get('location')).toBe('https://ecom.jeffistores.in/signin')
    expect(kept?.value).toBe('START50')
  })

  it('does nothing without a code, for what can’t be one, for the API and on a shop’s address', async () => {
    for (const path of ['/', '/?coupon=', '/?coupon=%3Cscript%3E', `/?coupon=${'A'.repeat(33)}`, '/api/ecom/plans?coupon=START50']) expect((await open(path)).kept, path).toBeUndefined()
    expect((await open('/?coupon=START50', 'jeffistores.in')).kept).toBeUndefined()
  })
})
