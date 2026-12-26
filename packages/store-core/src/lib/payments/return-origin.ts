import type { NextRequest } from 'next/server'

/** The address the shopper is on (the store's, its business portal's or its own domain's), for the way back from a
 *  payment page: their session lives on that host only. The edge sets both headers. */
export function requestOrigin(request: NextRequest): string {
  const first = (v: string | null) => (v ?? '').split(',')[0].trim()
  const host = first(request.headers.get('x-forwarded-host')) || first(request.headers.get('host')) || request.nextUrl.host
  const local = /^(localhost|127\.|\[::1\])/.test(host)
  const proto = first(request.headers.get('x-forwarded-proto')) || (local ? 'http' : 'https')
  return `${proto}://${host}`
}
