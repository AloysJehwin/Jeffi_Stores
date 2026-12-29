import 'server-only'
import type { Period } from '@/lib/overview/period'
import { controlPlanePool } from '@/lib/tenant-registry'
import { classifyChannel, isPaidChannel } from '@/lib/traffic/channels'
import { attribution } from '@controller/lib/marketing/ecom-traffic/report'
import { inIst } from '@controller/lib/overviews/ecom-platform'
import { FROM_CONTACT } from '@controller/lib/store-preview/model'
import type { CountKey, Numbers, Way } from './model'

// Whom each way reached in these days. A person, shop or preview counts once, on the day it first happened, so days add up.

const inDays = (col: string) => inIst(col, 1, 2)
/** Our own tries and numbers. `r` is the workflow run, `k` the contact. */
export const REAL_CONTACT = `NOT COALESCE(r.is_test OR r.is_dry, false) AND k.kind = 'lead' AND NOT EXISTS (SELECT 1 FROM outreach_program_state s WHERE k.phone = ANY(s.test_numbers))`

const CALLS = `
  SELECT count(*) FILTER (WHERE ${inDays('x.called')})::int AS contacts, count(*) FILTER (WHERE ${inDays('x.answered')})::int AS answers
    FROM (SELECT MIN(c.started_at) FILTER (WHERE c.status <> 'failed') AS called, MIN(c.answered_at) FILTER (WHERE c.status <> 'voicemail') AS answered
            FROM outreach_calls c JOIN outreach_contacts k ON k.id = c.contact_id LEFT JOIN workflow_runs r ON r.id = c.workflow_run_id
           WHERE c.direction = 'outbound' AND ${REAL_CONTACT}
           GROUP BY c.contact_id) x`

const WHATSAPP = `
  SELECT count(*) FILTER (WHERE ${inDays('x.first')})::int AS contacts, count(*) FILTER (WHERE ${inDays('x.answered')})::int AS answers
    FROM (SELECT MIN(m.created_at) AS first, MIN(m.created_at) FILTER (WHERE m.direction = 'in') AS answered
            FROM outreach_messages m JOIN outreach_contacts k ON k.id = m.contact_id LEFT JOIN workflow_runs r ON r.id = m.workflow_run_id
           WHERE COALESCE(m.status, '') NOT IN ('captured', 'failed') AND ${REAL_CONTACT}
           GROUP BY m.contact_id) x`

const MAILS = `
  SELECT count(*) FILTER (WHERE ${inDays('x.sent')})::int AS contacts, count(*) FILTER (WHERE ${inDays('x.replied_at')})::int AS answers
    FROM (SELECT t.replied_at, (SELECT MIN(m.sent_at) FROM outreach_mails m WHERE m.thread_id = t.id) AS sent FROM outreach_mail_threads t WHERE NOT t.is_test) x`

// A preview that went out by email counts on the day of that email, any other on the day it was made.
const PREVIEWS = `
  SELECT x.way, count(*) FILTER (WHERE ${inDays('x.at')})::int AS previews, count(*) FILTER (WHERE ${inDays('x.first_opened_at')})::int AS opened
    FROM (SELECT v.first_opened_at, COALESCE(t.sent, v.created_at) AS at, CASE WHEN t.sent IS NOT NULL THEN 'emails' WHEN v.source = $3::text THEN 'calls' ELSE 'known' END AS way
            FROM store_previews v
            LEFT JOIN (SELECT split_part(mt.preview_url, '/store-preview/', 2) AS token, MIN(m.sent_at) AS sent
                         FROM outreach_mail_threads mt JOIN outreach_mails m ON m.thread_id = mt.id
                        WHERE NOT mt.is_test AND mt.preview_url IS NOT NULL AND m.sent_at IS NOT NULL GROUP BY 1) t ON t.token = v.token) x
   GROUP BY x.way`

// Our own lists: written to for the first time, and the first click on a link.
const CAMPAIGNS = `
  SELECT count(*) FILTER (WHERE ${inDays('x.sent')})::int AS contacts, count(*) FILTER (WHERE ${inDays('x.clicked')})::int AS answers
    FROM (SELECT MIN(r.sent_at) AS sent, MIN(r.clicked_at) AS clicked FROM ecom_campaign_recipients r WHERE NOT r.test AND r.status = 'sent' GROUP BY lower(r.destination)) x`

const PARTNERS = `SELECT count(*)::int AS answers FROM partner_applications a WHERE ${inDays('a.created_at')}`

const VISITS = `
  SELECT LOWER(NULLIF(utm_source, '')) AS source, LOWER(NULLIF(utm_medium, '')) AS medium, NULLIF(utm_campaign, '') AS campaign, click_id, ref_host, count(*)::int AS visits
    FROM ecom_sessions WHERE ${inDays('started_at')} AND (click_id IS NOT NULL OR utm_medium IS NOT NULL) GROUP BY 1, 2, 3, 4, 5`

/** Contacts, answers, previews and opened previews; what nobody counts stays 0 (NOT_COUNTED). */
export async function addReach(n: Numbers, p: Period): Promise<void> {
  const db = controlPlanePool()
  const days = [p.from, p.to]
  const one = async (sql: string, way: Way) => {
    const row = (await db.query(sql, days)).rows[0] as Partial<Record<CountKey, number>>
    for (const [k, v] of Object.entries(row)) n[way][k as CountKey] += v ?? 0
  }
  await Promise.all([one(CALLS, 'calls'), one(WHATSAPP, 'whatsapp'), one(MAILS, 'emails'), one(CAMPAIGNS, 'known'), one(PARTNERS, 'partners')])
  const [previews, visits] = await Promise.all([db.query(PREVIEWS, [...days, FROM_CONTACT]), db.query(VISITS, days)])
  for (const r of previews.rows as { way: Way; previews: number; opened: number }[]) {
    n[r.way].previews += r.previews
    n[r.way].opened += r.opened
  }
  for (const v of visits.rows) if (isPaidChannel(classifyChannel(attribution(v)))) n.ads.contacts += v.visits
}
