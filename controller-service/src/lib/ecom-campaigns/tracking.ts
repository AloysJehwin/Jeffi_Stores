import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { addSuppression, pool } from './suppression'

// Per-recipient links on ecom.<root>/api/ecom/m/<o|c|u>/<token>: the open pixel, signed click redirects (so the
// route is no open redirect) and the unsubscribe page, which adds to the global list.

export const newToken = () => randomBytes(20).toString('base64url')

const base = () => `${ecomOrigin()}/api/ecom/m`
export const openUrl = (token: string) => `${base()}/o/${token}`
export const unsubscribeUrl = (token: string) => `${base()}/u/${token}`

function sign(token: string, url: string): string | null {
  const secret = process.env.SERVICE_AUTH_SECRET
  if (!secret) return null
  return createHmac('sha256', `ecom-campaign-link:${secret}`).update(`${token}\n${url}`).digest('base64url').slice(0, 22)
}

/** The tracked link for url, or url itself when links cannot be signed. */
export function clickUrl(token: string, url: string): string {
  const s = sign(token, url)
  return s ? `${base()}/c/${token}?u=${encodeURIComponent(url)}&s=${s}` : url
}

export function verifyClick(token: string, url: string, sig: string): boolean {
  const s = sign(token, url)
  if (!s || !/^https?:\/\//i.test(url)) return false
  const a = Buffer.from(s)
  const b = Buffer.from(sig || '')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** utm_content of a campaign's links, its id and step: a sign-up under another address still counts for it (outcomes.ts). */
export const linkMark = (campaignId: string, step: number) => `${campaignId.slice(0, 8)}.${step + 1}`
export const MARK_RE = /^[0-9a-f]{8}[.][0-9]{1,2}$/

/** utm_source/medium/campaign (and a mark, linkMark) added unless the link already names a source. */
export function withUtm(url: string, campaign: string, medium = 'email', mark?: string): string {
  try {
    const u = new URL(url)
    if (!u.searchParams.has('utm_source')) {
      u.searchParams.set('utm_source', 'jeffi_campaign')
      u.searchParams.set('utm_medium', medium)
      u.searchParams.set('utm_campaign', campaign.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'campaign')
      if (mark) u.searchParams.set('utm_content', mark)
    }
    return u.toString()
  } catch {
    return url
  }
}

/** A link to our own site takes the step's coupon along, so nobody has to type it (platform-coupons/link.ts). */
export function withCoupon(url: string, code?: string): string {
  if (!code) return url
  try {
    const u = new URL(url)
    if (u.origin === new URL(ecomOrigin()).origin && !u.searchParams.has('coupon')) u.searchParams.set('coupon', code)
    return u.toString()
  } catch {
    return url
  }
}

const TOKEN = /^[A-Za-z0-9_-]{16,40}$/

export async function recordOpen(token: string): Promise<void> {
  if (!TOKEN.test(token)) return
  const r = await pool().query(`UPDATE ecom_campaign_recipients SET opened_at = COALESCE(opened_at, now()) WHERE token = $1`, [token])
  if (!r.rowCount) await pool().query(`UPDATE onboarding_reminders SET opened_at = COALESCE(opened_at, now()) WHERE token = $1`, [token])
}

export async function recordClick(token: string): Promise<void> {
  if (!TOKEN.test(token)) return
  const r = await pool().query(`UPDATE ecom_campaign_recipients SET clicked_at = COALESCE(clicked_at, now()), opened_at = COALESCE(opened_at, now()) WHERE token = $1`, [token])
  if (!r.rowCount) await pool().query(`UPDATE onboarding_reminders SET clicked_at = COALESCE(clicked_at, now()), opened_at = COALESCE(opened_at, now()) WHERE token = $1`, [token])
}

export interface UnsubscribeTarget {
  destination: string
  channel: string
  test: boolean
  unsubscribed: boolean
}

export async function unsubscribeTarget(token: string): Promise<UnsubscribeTarget | null> {
  if (!TOKEN.test(token)) return null
  const r = await pool().query(`SELECT destination, channel, test, unsubscribed_at IS NOT NULL AS unsubscribed FROM ecom_campaign_recipients WHERE token = $1`, [token])
  return r.rows[0] ?? (await reminderTarget(token))
}

/** The same link in an onboarding reminder (onboarding_reminders.token): unsubscribed once the address is on the list. */
async function reminderTarget(token: string): Promise<UnsubscribeTarget | null> {
  const r = await pool().query(
    `SELECT lower(o.email) AS destination, 'email' AS channel, false AS test,
            EXISTS (SELECT 1 FROM ecom_marketing_suppressions s WHERE s.channel = 'email' AND s.value = lower(o.email)) AS unsubscribed
       FROM onboarding_reminders r JOIN owners o ON o.id = r.owner_id WHERE r.token = $1`,
    [token]
  )
  return r.rows[0] ?? null
}

/** Adds the address to the global list and marks its contacts opted out. A test send changes nothing. */
export async function unsubscribe(token: string): Promise<UnsubscribeTarget | null> {
  const t = await unsubscribeTarget(token)
  if (!t || t.test) return t
  await addSuppression(t.destination, 'unsubscribed', 'link')
  const col = t.channel === 'email' ? 'email' : 'phone'
  await pool().query(`UPDATE ecom_campaign_contacts SET consent = 'opted_out', updated_at = now() WHERE ${col} = $1 AND consent <> 'opted_out'`, [t.destination])
  await pool().query(`UPDATE ecom_campaign_recipients SET unsubscribed_at = COALESCE(unsubscribed_at, now()) WHERE token = $1`, [token])
  await pool().query(`UPDATE onboarding_reminders SET unsubscribed_at = COALESCE(unsubscribed_at, now()) WHERE token = $1`, [token])
  return { ...t, unsubscribed: true }
}

export const maskDestination = (d: string) =>
  d.includes('@') ? d.replace(/^(.)[^@]*(@.*)$/, '$1•••$2') : d.replace(/^(\+?\d{2})\d+(\d{2})$/, '$1••••••$2')
