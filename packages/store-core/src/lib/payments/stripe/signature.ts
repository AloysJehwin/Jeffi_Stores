// Stripe's webhook signature (docs.stripe.com/webhooks, "Verify webhook signatures manually"): HMAC-SHA256 of
// `${t}.${rawBody}` with the endpoint's signing secret, compared in constant time to every v1 entry, then the timestamp
// held to a tolerance. Other schemes (v0) and debug entries are ignored.
import { createHmac, timingSafeEqual } from 'crypto'

/** Stripe's libraries default to five minutes. */
export const SIGNATURE_TOLERANCE_SECONDS = 300

export function parseSignatureHeader(header: string): { t: number | null; v1: string[] } {
  let t: number | null = null
  const v1: string[] = []
  for (const part of header.split(',')) {
    const i = part.indexOf('=')
    if (i < 1) continue
    const k = part.slice(0, i).trim()
    const v = part.slice(i + 1).trim()
    if (k === 't' && /^\d+$/.test(v)) t = Number(v)
    else if (k === 'v1' && /^[0-9a-f]{64}$/i.test(v)) v1.push(v.toLowerCase())
  }
  return { t, v1 }
}

export const signPayload = (rawBody: string, t: number, secret: string): string =>
  createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex')

export type SignatureResult = 'ok' | 'missing' | 'mismatch' | 'stale'

/** `now` in seconds. Never with a tolerance of 0: that would turn the recency check off. */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  now: number = Math.floor(Date.now() / 1000),
  tolerance: number = SIGNATURE_TOLERANCE_SECONDS
): SignatureResult {
  if (!header || !secret) return 'missing'
  const { t, v1 } = parseSignatureHeader(header)
  if (t == null || !v1.length) return 'missing'
  const expected = Buffer.from(signPayload(rawBody, t, secret), 'hex')
  const match = v1.some(s => {
    const got = Buffer.from(s, 'hex')
    return got.length === expected.length && timingSafeEqual(got, expected)
  })
  if (!match) return 'mismatch'
  return Math.abs(now - t) > Math.max(1, tolerance) ? 'stale' : 'ok'
}
