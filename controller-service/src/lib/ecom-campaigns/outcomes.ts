import { BILLING_LINE_MRR_SQL, PLATFORM_TENANT_ID } from '@controller/lib/overviews/ecom-platform'
import { OWNER_ADDRESSES, REAL_OWNER } from './people'
import { pool } from './suppression'
import { MARK_RE } from './tracking'
import { OUTCOME_DAYS } from './types'

// What the messages brought: owners who signed up, started the setup, paid a plan, signed in again or took the step's
// coupon within OUTCOME_DAYS of one, read live from their own rows. Each counts for the last message they had clicked by then, else for the last one
// they had got. Whoever signs up under another address counts through the link they came by (owner_attribution).

/** 'used': of the coupons taken, those that have been used since. */
export const OUTCOMES = ['signed_up', 'started', 'paid', 'back', 'took', 'used'] as const
export type Outcome = (typeof OUTCOMES)[number]

export interface OutcomeRow {
  campaign_id: string
  step: number
  what: Outcome
  /** The owner; for 'paid' the shop, for a coupon its claim. */
  who: string
  clicked: boolean
  /** The shop's plan a month, in rupees ('paid' only). */
  inr: number
}

/** After a click, and after the message alone. */
export interface Split {
  click: number
  sent: number
}

export type Brought = Record<Outcome | 'monthly', Split>

// The name a link carries (tracking.ts withUtm), for links from before they had a mark.
const NAME = `left(regexp_replace(regexp_replace(lower(c.name), '[^a-z0-9]+', '-', 'g'), '^-|-$', '', 'g'), 60)`
const MARKED = `a.utm->>'utm_content' ~ '${MARK_RE.source}'`

// 'paid' is a shop's first plan payment, or one after its paid time had run out: a renewal is nothing a message brought.
const SQL = `
  WITH p AS (
    SELECT o.id, o.created_at, d.created_at AS started_at, ${OWNER_ADDRESSES} AS reach
      FROM owners o LEFT JOIN onboarding_drafts d ON d.owner_id = o.id WHERE ${REAL_OWNER}
  ), via AS (
    SELECT a.owner_id, a.first_seen_at AS at, c.id AS campaign_id, CASE WHEN ${MARKED} THEN split_part(a.utm->>'utm_content', '.', 2)::int - 1 ELSE 0 END AS step
      FROM owner_attribution a
      JOIN ecom_campaigns c ON CASE WHEN ${MARKED} THEN left(c.id::text, 8) = split_part(a.utm->>'utm_content', '.', 1) ELSE a.utm->>'utm_campaign' = ${NAME} END
     WHERE a.utm->>'utm_source' = 'jeffi_campaign'
  ), charge AS (
    SELECT ch.tenant_id, ch.charged_at AS at, COALESCE(ch.period_end, ch.charged_at + interval '1 month') AS until, SUM(${BILLING_LINE_MRR_SQL}) AS inr
      FROM billing_charges ch JOIN billing_subscriptions b ON b.id = ch.subscription_id
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ch.lines) = 'array' THEN ch.lines ELSE '[]'::jsonb END) e
     WHERE ch.amount_paise > 0 AND e->>'kind' = 'store_plan' AND ch.tenant_id <> $2
     GROUP BY ch.id, ch.tenant_id, ch.charged_at, ch.period_end
  ), ev AS (
    SELECT id AS owner_id, id AS who, 'signed_up' AS what, created_at AS at, 0::numeric AS inr, NULL::text AS coupon FROM p
    UNION ALL SELECT id, id, 'started', started_at, 0, NULL FROM p WHERE started_at IS NOT NULL
    UNION ALL SELECT ot.owner_id, c.tenant_id, 'paid', c.at, c.inr, NULL FROM charge c JOIN owner_tenants ot ON ot.tenant_id = c.tenant_id AND ot.role = 'owner'
       WHERE NOT EXISTS (SELECT 1 FROM charge x WHERE x.tenant_id = c.tenant_id AND x.at < c.at AND x.until > c.at - interval '15 days')
    UNION ALL SELECT s.principal_id, s.principal_id, 'back', x.at, 0, NULL FROM auth_sessions s CROSS JOIN LATERAL (VALUES (s.created_at), (s.last_seen_at)) x(at)
       WHERE s.principal_type = 'owner'
    UNION ALL SELECT k.owner_id, k.id, x.what, k.claimed_at, 0, k.coupon_id::text FROM platform_coupon_claims k CROSS JOIN (VALUES ('took'), ('used')) x(what)
       WHERE x.what = 'took' OR EXISTS (SELECT 1 FROM platform_coupon_uses u WHERE u.claim_id = k.id AND u.state = 'used')
  )
  SELECT DISTINCT ON (m.campaign_id, ev.what, ev.who) m.campaign_id, m.step, ev.what, ev.who, m.clicked, ev.inr::float8 AS inr
    FROM ev JOIN p ON p.id = ev.owner_id
   CROSS JOIN LATERAL (
     SELECT q.* FROM (
       SELECT r.campaign_id, r.step::int AS step, COALESCE(r.clicked_at <= ev.at, false) AS clicked, r.sent_at FROM ecom_campaign_recipients r
        WHERE r.destination = ANY(p.reach) AND r.status = 'sent' AND NOT r.test AND r.bounced_at IS NULL
          AND r.sent_at <= ev.at AND r.sent_at > ev.at - make_interval(days => $1::int)
       UNION ALL
       SELECT v.campaign_id, v.step, true, v.at FROM via v WHERE v.owner_id = p.id AND v.at <= ev.at AND v.at > ev.at - make_interval(days => $1::int)
     ) q WHERE (ev.what <> 'back' OR p.created_at < q.sent_at)
          AND (ev.coupon IS NULL OR EXISTS (SELECT 1 FROM ecom_campaigns c WHERE c.id = q.campaign_id AND c.steps->q.step->>'coupon' = ev.coupon))
     ORDER BY q.clicked DESC, q.sent_at DESC LIMIT 1
   ) m
   ORDER BY m.campaign_id, ev.what, ev.who, m.clicked DESC, ev.at`

/** Every outcome with the message it counts for; null when it could not be read, so a list still opens. */
export async function readOutcomes(): Promise<OutcomeRow[] | null> {
  try {
    return (await pool().query(SQL, [OUTCOME_DAYS, PLATFORM_TENANT_ID])).rows
  } catch (e) {
    console.error('[ecom-campaigns] outcomes:', e)
    return null
  }
}

/** Adds rows up; whoever is in several of them for the same thing counts once, after a click if there was one. */
export function tally(rows: OutcomeRow[]): Brought {
  const none = (): Split => ({ click: 0, sent: 0 })
  const out: Brought = { signed_up: none(), started: none(), paid: none(), back: none(), took: none(), used: none(), monthly: none() }
  const seen = new Set<string>()
  for (const r of [...rows].sort((a, b) => Number(b.clicked) - Number(a.clicked))) {
    const key = `${r.what}:${r.who}`
    if (seen.has(key)) continue
    seen.add(key)
    const side = r.clicked ? 'click' : 'sent'
    out[r.what][side]++
    if (r.what === 'paid') out.monthly[side] += r.inr
  }
  return out
}

/** What one campaign brought, from every outcome. */
export const broughtBy = (rows: OutcomeRow[] | null, campaignId: string): Brought | null => rows && tally(rows.filter(r => r.campaign_id === campaignId))
