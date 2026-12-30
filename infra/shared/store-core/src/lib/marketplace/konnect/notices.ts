import { createHash, timingSafeEqual } from 'crypto'

// Konnect's order notices carry no signature (webhooks/order-events.md): the address we give Konnect holds our
// secret (?key=…), or Konnect's fixed header x-push-token sends it. A notice that passes only tells us which
// order to read again through the API; its body is never trusted as the order.

export interface NoticeSecret {
  push_token?: string | null
  push_token_prev?: string | null
  push_token_rotated_at?: string | null
}

const PREV_TTL_MS = 24 * 3600_000
const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest()
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))

/** The secret a notice presents: ?key= in the address, else the x-push-token header. */
export function presentedSecret(input: { headers: Headers; url: string }): string | null {
  let key: string | null = null
  try {
    key = new URL(input.url).searchParams.get('key')
  } catch {
    key = null
  }
  return key || input.headers.get('x-push-token') || null
}

/** Current secret, or the previous one for 24 h after a change. */
export function noticeValid(input: { headers: Headers; url: string }, secret: NoticeSecret, now = Date.now()): boolean {
  const got = presentedSecret(input)
  if (!got || !secret.push_token) return false
  const at = secret.push_token_rotated_at ? Date.parse(secret.push_token_rotated_at) : NaN
  const prev = !!secret.push_token_prev && Number.isFinite(at) && now - at <= PREV_TTL_MS && same(got, secret.push_token_prev)
  return same(got, secret.push_token) || prev
}

/** The address to paste into Konnect's Event Triggers. */
export function noticeAddress(webhookUrl: string, secret: string): string {
  const u = new URL(webhookUrl)
  u.searchParams.set('key', secret)
  return u.toString()
}
