import { broughtBy, readOutcomes, tally, type Brought } from './outcomes'
import { pool } from './suppression'
import { RECIPIENT_STATUSES, CHANNELS, type Channel, type RecipientStatus } from './types'

// A campaign's results: totals, per channel and step, a daily series and every recipient. Test sends are left out
// of the figures and listed only when asked for.

export interface Counts {
  sent: number
  failed: number
  skipped: number
  suppressed: number
  sending: number
  /** WhatsApp and SMS among the sent, and how many of them arrived. */
  messages: number
  delivered: number
  /** Emails opened and WhatsApp read. */
  opened: number
  clicked: number
  unsubscribed: number
  bounced: number
  complained: number
}

export interface Insights {
  /** What it brought (outcomes.ts); null when that could not be read. */
  brought: Brought | null
  broughtBySteps: { step: number; brought: Brought }[]
  totals: Counts & { tests: number }
  byChannel: (Counts & { channel: Channel })[]
  bySteps: (Counts & { step: number })[]
  daily: { day: string; sent: number; opened: number; clicked: number }[]
  reasons: { reason: string; n: number }[]
}

const COUNTS = `count(*) FILTER (WHERE status = 'sent')::int AS sent, count(*) FILTER (WHERE status = 'failed')::int AS failed,
  count(*) FILTER (WHERE status = 'skipped')::int AS skipped, count(*) FILTER (WHERE status = 'suppressed')::int AS suppressed,
  count(*) FILTER (WHERE status = 'sending')::int AS sending, count(*) FILTER (WHERE status = 'sent' AND channel <> 'email')::int AS messages, count(delivered_at)::int AS delivered,
  count(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened,
  count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked, count(*) FILTER (WHERE unsubscribed_at IS NOT NULL)::int AS unsubscribed,
  count(bounced_at)::int AS bounced, count(complained_at)::int AS complained`

export async function campaignInsights(id: string, days = 30): Promise<Insights> {
  const q = (sql: string, p: unknown[] = [id]) => pool().query(sql, p).then(r => r.rows)
  const [totals, byChannel, bySteps, daily, reasons, outcomes] = await Promise.all([
    q(`SELECT ${COUNTS}, (SELECT count(*)::int FROM ecom_campaign_recipients WHERE campaign_id = $1 AND test) AS tests FROM ecom_campaign_recipients WHERE campaign_id = $1 AND NOT test`),
    q(`SELECT channel, ${COUNTS} FROM ecom_campaign_recipients WHERE campaign_id = $1 AND NOT test GROUP BY channel ORDER BY channel`),
    q(`SELECT step, ${COUNTS} FROM ecom_campaign_recipients WHERE campaign_id = $1 AND NOT test GROUP BY step ORDER BY step`),
    q(
      `WITH d AS (SELECT generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - ($2::int - 1), (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day')::date AS day),
            r AS (SELECT sent_at, opened_at, clicked_at FROM ecom_campaign_recipients WHERE campaign_id = $1 AND NOT test)
       SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
              (SELECT count(*) FROM r WHERE (r.sent_at AT TIME ZONE 'Asia/Kolkata')::date = d.day)::int AS sent,
              (SELECT count(*) FROM r WHERE (r.opened_at AT TIME ZONE 'Asia/Kolkata')::date = d.day)::int AS opened,
              (SELECT count(*) FROM r WHERE (r.clicked_at AT TIME ZONE 'Asia/Kolkata')::date = d.day)::int AS clicked
         FROM d ORDER BY d.day`,
      [id, Math.min(90, Math.max(1, days))]
    ),
    q(`SELECT COALESCE(reason, status) AS reason, count(*)::int AS n FROM ecom_campaign_recipients
        WHERE campaign_id = $1 AND NOT test AND status IN ('failed', 'skipped', 'suppressed') GROUP BY 1 ORDER BY 2 DESC LIMIT 10`),
    readOutcomes(),
  ])
  const mine = outcomes?.filter(o => o.campaign_id === id) ?? []
  return {
    totals: totals[0], byChannel, bySteps, daily, reasons, brought: broughtBy(outcomes, id),
    broughtBySteps: [...new Set(mine.map(o => o.step))].sort((a, b) => a - b).map(step => ({ step, brought: tally(mine.filter(o => o.step === step)) })),
  }
}

export interface RecipientRow {
  id: string
  contact_id: string | null
  step: number
  channel: Channel
  destination: string
  name: string | null
  status: RecipientStatus
  reason: string | null
  /** The language a WhatsApp or SMS went out in. */
  locale: string | null
  test: boolean
  sent_at: string | null
  delivered_at: string | null
  opened_at: string | null
  clicked_at: string | null
  unsubscribed_at: string | null
  bounced_at: string | null
  complained_at: string | null
}

export async function listRecipients(
  id: string,
  o: { status?: string; channel?: string; step?: number | null; q?: string; tests?: boolean; limit: number; offset: number }
): Promise<{ rows: RecipientRow[]; total: number }> {
  const p: unknown[] = [id]
  const where = ['campaign_id = $1', o.tests ? 'test' : 'NOT test']
  if (o.status && (RECIPIENT_STATUSES as readonly string[]).includes(o.status)) where.push(`status = $${p.push(o.status)}`)
  else if (o.status === 'delivered') where.push('delivered_at IS NOT NULL')
  else if (o.status === 'opened') where.push('opened_at IS NOT NULL')
  else if (o.status === 'clicked') where.push('clicked_at IS NOT NULL')
  else if (o.status === 'unsubscribed') where.push('unsubscribed_at IS NOT NULL')
  else if (o.status === 'bounced') where.push('bounced_at IS NOT NULL')
  else if (o.status === 'complained') where.push('complained_at IS NOT NULL')
  if (o.channel && (CHANNELS as readonly string[]).includes(o.channel)) where.push(`channel = $${p.push(o.channel)}`)
  if (o.step != null && Number.isInteger(o.step)) where.push(`step = $${p.push(o.step)}`)
  const q = o.q?.trim()
  if (q) where.push(`(destination ILIKE '%' || $${p.push(q)} || '%' OR name ILIKE '%' || $${p.length} || '%')`)
  const w = where.join(' AND ')
  const [rows, total] = await Promise.all([
    pool().query(
      `SELECT id, contact_id, step, channel, destination, name, status, reason, locale, test, sent_at, delivered_at, opened_at, clicked_at, unsubscribed_at, bounced_at, complained_at
         FROM ecom_campaign_recipients WHERE ${w} ORDER BY COALESCE(sent_at, now()) DESC, id LIMIT $${p.length + 1} OFFSET $${p.length + 2}`,
      [...p, o.limit, o.offset]
    ),
    pool().query(`SELECT count(*)::int AS n FROM ecom_campaign_recipients WHERE ${w}`, p),
  ])
  return { rows: rows.rows, total: total.rows[0]?.n ?? 0 }
}
