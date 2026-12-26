import type { NextRequest, NextResponse } from 'next/server'
import { COUPON_CODE, cleanCouponCode } from './types'

// A coupon's link: https://<portal>/?coupon=CODE, on any page of the portal. The code waits in a first-party cookie until
// the owner is signed in (CouponLink takes it then, the coupons route forgets it). The middleware sets it, so a page that
// redirects at once (/signup for somebody signed in) keeps the code too. It is what the visitor came for: no consent.

export const COUPON_COOKIE = 'jeffi_coupon'
export const COUPON_COOKIE_MAX_AGE_S = 30 * 24 * 60 * 60

/** The code in a link or in the cookie; null for what can't be one. */
export function linkCode(raw: string | null | undefined): string | null {
  const code = cleanCouponCode(raw ?? '')
  return COUPON_CODE.test(code) ? code : null
}

/** Keeps the code of a portal link in the answer's cookie. */
export function keepLinkCoupon(request: NextRequest, response: NextResponse | null | undefined): void {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.hostname
  if (!response || !host.startsWith('ecom.') || request.nextUrl.pathname.startsWith('/api/')) return
  const code = linkCode(request.nextUrl.searchParams.get('coupon'))
  if (!code) return
  response.cookies.set(COUPON_COOKIE, code, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: COUPON_COOKIE_MAX_AGE_S,
    path: '/',
  })
}
