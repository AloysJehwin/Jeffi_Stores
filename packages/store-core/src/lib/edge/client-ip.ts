// Who is calling, for the rate limiter. Behind CloudFront the socket peer is an edge, so the viewer is in
// CloudFront-Viewer-Address, trusted only when the request carries the origin secret CloudFront adds (same check as
// mobile-service/src/server.ts).
import { isIP } from 'node:net'
import { timingSafeEqual } from 'node:crypto'

type HeaderBag = { get(name: string): string | null }

const UNKNOWN = '127.0.0.1'

/** Whether the request carries the origin secret CloudFront adds; false while EDGE_ORIGIN_SECRET is unset. */
export function isEdgeRequest(headers: HeaderBag): boolean {
  const secret = process.env.EDGE_ORIGIN_SECRET
  const got = headers.get('x-jeffi-edge')
  if (!secret || !got) return false
  const a = Buffer.from(got)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

// "ip:port"; an IPv6 address has no brackets, so the last ":" part is always the port.
function viewerAddress(headers: HeaderBag): string | null {
  const raw = headers.get('cloudfront-viewer-address')?.trim()
  const i = raw ? raw.lastIndexOf(':') : -1
  if (!raw || i <= 0) return null
  const ip = raw.slice(0, i).replace(/^\[|\]$/g, '')
  return isIP(ip) ? ip : null
}

/** The client's address. Until EDGE_ORIGIN_SECRET is set the lookup is the old one (first X-Forwarded-For entry, which a client can forge), so rolling this out never keys the limiter on edge addresses. */
export function clientIp(headers: HeaderBag): string {
  const xff = headers.get('x-forwarded-for')
  if (!process.env.EDGE_ORIGIN_SECRET) return xff?.split(',')[0]?.trim() || headers.get('x-real-ip') || UNKNOWN
  // x-real-ip is set from the socket by Traefik, which drops a client's copy; the right-most entry is the one it appended.
  const last = xff?.split(',').map(s => s.trim()).filter(Boolean).pop()
  return (isEdgeRequest(headers) ? viewerAddress(headers) : null) || headers.get('x-real-ip') || last || UNKNOWN
}
