import crypto from 'crypto'

// Campaign click links (/api/email-events/click) are signed, so nobody else can use a store's address to send people
// to a site of their choice. The key is CRON_SECRET: the admin app (sends) and the storefront (answers) both have it.
// All stores share that key, so the signature covers the store's host too.

/** 16 characters over the store's host, the sent id and the destination; null when links can't be signed. */
export function signClick(baseUrl: string, sentId: string, url: string): string | null {
  const key = process.env.CRON_SECRET
  if (!key || !URL.canParse(baseUrl)) return null
  const payload = JSON.stringify([new URL(baseUrl).host, sentId, url])
  return crypto.createHmac('sha256', key).update(`email-click:${payload}`).digest('base64url').slice(0, 16)
}

export function verifyClick(baseUrl: string, sentId: string, url: string, given: string): boolean {
  const want = Buffer.from(signClick(baseUrl, sentId, url) ?? '')
  const got = Buffer.from(given)
  return want.length > 0 && got.length === want.length && crypto.timingSafeEqual(got, want)
}
