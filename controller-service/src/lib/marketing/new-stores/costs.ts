import 'server-only'
import { MESSAGING_COST_INR, type MessagingChannel } from '@jeffi/pricing'
import type { Period } from '@/lib/overview/period'
import { controlPlanePool } from '@/lib/tenant-registry'
import { inIst } from '@controller/lib/overviews/ecom-platform'
import { adSpend } from './ads'
import type { CostGap, Numbers, Way } from './model'
import { REAL_CONTACT } from './reach'

// What each way cost us in these days, in paise. A cost nobody recorded is a gap beside the rest, never 0.

const inDays = (col: string) => inIst(col, 1, 2)

// The phone company's price arrives minutes after a call; an unanswered call may never get one.
const CALLS = `
  SELECT COALESCE(SUM(COALESCE(c.cost_paise, 0) + COALESCE(c.ai_cost_paise, 0)), 0)::float8 AS paise,
         count(*) FILTER (WHERE c.cost_paise IS NULL AND c.answered_at IS NOT NULL)::int AS unpriced
    FROM outreach_calls c JOIN outreach_contacts k ON k.id = c.contact_id LEFT JOIN workflow_runs r ON r.id = c.workflow_run_id
   WHERE ${inDays('c.started_at')} AND ${REAL_CONTACT}`

const WHATSAPP = `
  SELECT count(*)::int AS n FROM outreach_messages m JOIN outreach_contacts k ON k.id = m.contact_id LEFT JOIN workflow_runs r ON r.id = m.workflow_run_id
   WHERE ${inDays('m.created_at')} AND m.direction = 'out' AND COALESCE(m.status, '') NOT IN ('captured', 'failed') AND ${REAL_CONTACT}`

const MAILS = `SELECT count(*)::int AS n FROM outreach_mails m JOIN outreach_mail_threads t ON t.id = m.thread_id WHERE NOT t.is_test AND ${inDays('m.sent_at')}`

const CAMPAIGNS = `SELECT r.channel, count(*)::int AS n FROM ecom_campaign_recipients r WHERE NOT r.test AND r.status = 'sent' AND ${inDays('r.sent_at')} GROUP BY 1`

const COMMISSIONS = `SELECT COALESCE(SUM(c.commission_paise), 0)::float8 AS paise FROM partner_commissions c WHERE c.status <> 'void' AND ${inDays('c.created_at')}`

// The AI steps of our workflows (a step's usage is in rupees): the way is what the run did.
const AI_STEPS = `
  SELECT x.way, SUM(x.inr)::float8 AS inr
    FROM (SELECT (s.output #>> '{usage,cost}')::numeric AS inr,
                 CASE WHEN EXISTS (SELECT 1 FROM outreach_mail_threads t WHERE t.run_id = r.id) THEN 'emails'
                      WHEN EXISTS (SELECT 1 FROM outreach_calls c JOIN outreach_contacts k ON k.id = c.contact_id WHERE c.workflow_run_id = r.id AND k.kind = 'lead') THEN 'calls'
                      WHEN EXISTS (SELECT 1 FROM outreach_messages m JOIN outreach_contacts k ON k.id = m.contact_id WHERE m.workflow_run_id = r.id AND k.kind = 'lead') THEN 'whatsapp' END AS way
            FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
           WHERE ${inDays('s.finished_at')} AND jsonb_typeof(s.output #> '{usage,cost}') = 'number' AND NOT COALESCE(r.is_test OR r.is_dry, false)) x
   WHERE x.way IS NOT NULL GROUP BY x.way`

/** AI designs of stores nobody paid for: what they cost us, on the owner's way. */
const DESIGNS = `
  SELECT s.owner_id::text AS owner, SUM(s.spent_inr)::float8 AS inr FROM site_studio_sessions s
   WHERE s.product = 'store' AND s.spent_inr > 0 AND ${inDays('COALESCE(s.generated_at, s.created_at)')}
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.design_payments) = 'array' THEN s.design_payments ELSE '[]'::jsonb END) d
                      WHERE d.value ? 'payment' AND (d.value->>'inr')::numeric > 0)
     AND NOT EXISTS (SELECT 1 FROM owners o JOIN controller_users cu ON lower(cu.email) = lower(o.email) WHERE o.id = s.owner_id)
   GROUP BY 1`

export interface FreeDesign {
  owner: string
  inr: number
}
export const freeDesigns = async (p: Period): Promise<FreeDesign[]> => (await controlPlanePool().query(DESIGNS, [p.from, p.to])).rows

export async function addCosts(n: Numbers, p: Period, designs: FreeDesign[], ways: Map<string, Way>): Promise<void> {
  const db = controlPlanePool()
  const ask = async (sql: string) => (await db.query(sql, [p.from, p.to])).rows
  const add = (way: Way, paise: number, gap?: CostGap | false) => {
    n[way].cost.paise += Math.round(paise)
    if (gap && !n[way].cost.gaps.includes(gap)) n[way].cost.gaps.push(gap)
  }
  const [calls, whatsapp, mails, campaigns, commissions, steps, ads] = await Promise.all([ask(CALLS), ask(WHATSAPP), ask(MAILS), ask(CAMPAIGNS), ask(COMMISSIONS), ask(AI_STEPS), adSpend(p)])
  add('calls', calls[0].paise, calls[0].unpriced > 0 && 'call_price')
  add('whatsapp', whatsapp[0].n * MESSAGING_COST_INR.whatsapp * 100)
  // The mailbox of its own has a price by the month that nobody types in anywhere.
  add('emails', 0, mails[0].n > 0 && 'mailbox')
  for (const c of campaigns) add('known', c.n * (MESSAGING_COST_INR[c.channel as MessagingChannel] ?? 0) * 100)
  add('partners', commissions[0].paise)
  for (const s of steps) add(s.way as Way, s.inr * 100)
  add('ads', ads.paise)
  for (const gap of ads.gaps) add('ads', 0, gap)
  for (const d of designs) add(ways.get(d.owner) ?? 'own', d.inr * 100)
}
