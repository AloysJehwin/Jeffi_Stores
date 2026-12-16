import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { parseLandingParams } from '@/lib/shared/attribution'
import { referrerHost } from '@/lib/traffic/channels'
import type { ParsedUa } from '@/lib/traffic/user-agent'
import type { Geo } from './geo'

// Visit tracking for ecom.jeffistores.in: what the tracker beacons to POST /api/ecom/track, kept in ecom_sessions (one
// row per visit) and ecom_events (what it did). Written through the control-plane pool, as showcase-service does for
// showcase_sessions.

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/g
const text = (v: string | undefined, max: number) => {
  const s = (v ?? '').replace(CONTROL_RE, '').trim()
  return s ? s.slice(0, max) : null
}
const int = (lo: number, hi: number) => z.number().transform(n => Math.min(hi, Math.max(lo, Math.round(n))))

export const Beacon = z.object({
  s: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  t: z.enum(['pageview', 'ping', 'signup', 'apply', 'checkout', 'purchase']),
  p: z.string().max(2000).optional(),
  r: z.string().max(2000).optional(),
  q: z.string().max(2000).optional(),
  sc: int(0, 100).optional(),
  en: int(0, 86_400_000).optional(),
  tz: z.string().max(64).optional(),
  lang: z.string().max(35).optional(),
  sw: int(0, 32_000).optional(),
  sh: int(0, 32_000).optional(),
  vw: int(0, 32_000).optional(),
  net: z.string().max(8).optional(),
})
export type BeaconInput = z.infer<typeof Beacon>

/** A visitor's key: stable for their IP and browser, not reversible to either, apart from the Showcases' keys. */
export function visitorKey(ip: string, ua: string): string {
  return createHmac('sha256', process.env.JWT_SECRET || 'ecom-visitor').update(`ecom|${ip}|${ua}`).digest('hex').slice(0, 32)
}

/** Path only, no query or hash. */
const pathOf = (p: string | undefined) => text((p ?? '/').split(/[?#]/)[0] || '/', 500) ?? '/'

/** Origin and path of the referrer; its query (search terms, tokens) is dropped. */
function referrerOf(r: string | undefined): string | null {
  if (!r) return null
  try {
    const u = new URL(r)
    return u.protocol === 'http:' || u.protocol === 'https:' ? text(`${u.origin}${u.pathname}`, 500) : null
  } catch {
    return null
  }
}

const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid'] as const

function landing(q: string | undefined, path: string) {
  const a = parseLandingParams(q ?? '', path)
  const params = new URLSearchParams((q ?? '').replace(/^\?/, ''))
  const click = CLICK_IDS.find(k => (k === 'msclkid' ? params.get(k) : a?.[k]))
  return {
    utm_source: a?.utm_source ?? null,
    utm_medium: a?.utm_medium ?? null,
    utm_campaign: a?.utm_campaign ?? null,
    utm_term: a?.utm_term ?? null,
    utm_content: a?.utm_content ?? null,
    click_id: click ?? null,
  }
}

export interface TrackContext {
  visitorKey: string
  ua: ParsedUa
  geo: Geo
}

/** Records one beacon. A page view opens (or extends) the visit; anything else for an unknown visit is dropped. */
export async function recordBeacon(b: BeaconInput, ctx: TrackContext): Promise<void> {
  const pool = controlPlanePool()
  const path = pathOf(b.p)
  if (b.t === 'pageview') {
    const ref = referrerOf(b.r)
    const l = landing(b.q, path)
    await pool.query(
      `WITH s AS (
         INSERT INTO ecom_sessions (session_id, visitor_key, is_new, landing_path, referrer, ref_host,
           utm_source, utm_medium, utm_campaign, utm_term, utm_content, click_id, device, browser, os, country, region, city,
           timezone, language, screen_w, screen_h, viewport_w, net)
         VALUES ($1::text, $2::text,
           NOT EXISTS (SELECT 1 FROM ecom_sessions p WHERE p.visitor_key = $2::text AND p.started_at > now() - interval '90 days'),
           $3::text, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
         ON CONFLICT (session_id) DO UPDATE SET pageviews = ecom_sessions.pageviews + 1, last_seen_at = now()
         RETURNING session_id
       )
       INSERT INTO ecom_events (session_id, type, path) SELECT session_id, 'pageview', $3::text FROM s`,
      [
        b.s,
        ctx.visitorKey,
        path,
        ref,
        ref ? referrerHost(ref)?.slice(0, 253) ?? null : null,
        l.utm_source,
        l.utm_medium,
        l.utm_campaign,
        l.utm_term,
        l.utm_content,
        l.click_id,
        ctx.ua.device,
        ctx.ua.browser.slice(0, 32),
        ctx.ua.os.slice(0, 32),
        ctx.geo.country,
        ctx.geo.region,
        ctx.geo.city,
        text(b.tz, 64),
        text(b.lang, 16),
        b.sw || null,
        b.sh || null,
        b.vw || null,
        text(b.net, 8),
      ]
    )
    return
  }

  await pool.query(
    `WITH s AS (
       UPDATE ecom_sessions
          SET last_seen_at = now(),
              max_scroll = GREATEST(max_scroll, $2::int),
              engaged_ms = GREATEST(engaged_ms, $3::int),
              signup_at = CASE WHEN $4::text = 'signup' THEN COALESCE(signup_at, now()) ELSE signup_at END,
              applied_at = CASE WHEN $4::text = 'apply' THEN COALESCE(applied_at, now()) ELSE applied_at END,
              checkout_at = CASE WHEN $4::text = 'checkout' THEN COALESCE(checkout_at, now()) ELSE checkout_at END,
              paid_at = CASE WHEN $4::text = 'purchase' THEN COALESCE(paid_at, now()) ELSE paid_at END
        WHERE session_id = $1::text
        RETURNING session_id
     )
     INSERT INTO ecom_events (session_id, type, path) SELECT session_id, $4::text, $5::text FROM s WHERE $4::text <> 'ping'`,
    [b.s, b.sc ?? 0, b.en ?? 0, b.t, path]
  )
}
