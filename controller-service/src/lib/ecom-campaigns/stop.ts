import { addSuppression, pool } from './suppression'

// A campaign stops itself before it harms the sending address: returned mail, spam reports and a run of failed sends
// pause it, and a person decides whether it goes on. Mailbox providers act from about 5% returned or 0.1% reported.

const RETURNED = { min: 3, share: 0.05 }
const REPORTED = 0.001
const FAILED_RUN = 5

export interface MailCounts {
  sent: number
  bounced: number
  complained: number
}

/** Why a campaign with these results must not go on, or null. */
export function stopReason(c: MailCounts): string | null {
  if (!c.sent) return null
  if (c.complained / c.sent > REPORTED) return `Paused: ${c.complained} of ${c.sent} emails were reported as spam`
  if (c.bounced >= RETURNED.min && c.bounced / c.sent > RETURNED.share) return `Paused: ${c.bounced} of ${c.sent} emails came back, so check the addresses first`
  return null
}

async function pause(campaignId: string, reason: string): Promise<void> {
  await pool().query(`UPDATE ecom_campaigns SET status = 'paused', last_error = $2, updated_at = now() WHERE id = $1 AND status IN ('scheduled', 'running')`, [campaignId, reason.slice(0, 500)])
}

/** The provider's word on one address (dead, or it reported us): marked on its last campaign email, never mailed again. */
export async function mailFeedback(address: string, kind: 'bounced' | 'complaint'): Promise<void> {
  const to = address.trim().toLowerCase()
  const known = await pool().query(
    `SELECT 1 FROM ecom_campaign_recipients WHERE destination = $1::varchar
     UNION ALL SELECT 1 FROM ecom_campaign_contacts WHERE lower(email) = $1::varchar
     UNION ALL SELECT 1 FROM owners WHERE lower(email) = $1::varchar LIMIT 1`,
    [to]
  )
  // Notices cover every mail of the domain; a store's own customers never land on the platform's list.
  if (!known.rowCount) return
  await addSuppression(to, kind, 'ses')
  const col = kind === 'bounced' ? 'bounced_at' : 'complained_at'
  const r = await pool().query(
    `UPDATE ecom_campaign_recipients SET ${col} = COALESCE(${col}, now())
      WHERE id = (SELECT id FROM ecom_campaign_recipients WHERE destination = $1 AND channel = 'email' AND status = 'sent' AND NOT test
                   AND sent_at > now() - interval '30 days' ORDER BY sent_at DESC LIMIT 1) RETURNING campaign_id`,
    [to]
  )
  const campaignId = r.rows[0]?.campaign_id
  if (!campaignId) return
  const n = await pool().query(
    `SELECT count(*)::int AS sent, count(bounced_at)::int AS bounced, count(complained_at)::int AS complained
       FROM ecom_campaign_recipients WHERE campaign_id = $1 AND channel = 'email' AND status = 'sent' AND NOT test`,
    [campaignId]
  )
  const reason = stopReason(n.rows[0])
  if (reason) await pause(campaignId, reason)
}

/** True when the last messages all failed: the sender is down or blocked, and going on would only burn the list. */
export async function stopIfFailing(campaignId: string): Promise<boolean> {
  const r = await pool().query(
    `SELECT status, reason FROM ecom_campaign_recipients WHERE campaign_id = $1 AND NOT test AND status IN ('sent', 'failed') ORDER BY sent_at DESC LIMIT $2::int`,
    [campaignId, FAILED_RUN]
  )
  if (r.rows.length < FAILED_RUN || r.rows.some(x => x.status !== 'failed')) return false
  await pause(campaignId, `Paused: the last ${FAILED_RUN} messages could not be sent (${r.rows[0].reason ?? 'no reason given'})`)
  return true
}
