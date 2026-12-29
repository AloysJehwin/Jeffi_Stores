import 'server-only'
import { addSuppression as blockMail } from '@controller/lib/ecom-campaigns/suppression'
import { outreachPool } from '../db'
import { recordEvent } from '../events'
import { saysNo } from './no-contact'
import { stopMails } from './settings'
import { markThread } from './threads'

// What comes back without anybody writing: a mail that cannot be delivered, one marked as spam. Mail providers judge a
// sender by both, so too many of them hold all sending until a person has looked.

export const WINDOW_DAYS = 7
export const COMPLAINTS_MAX = 2
/** More than this share of the mails came back. */
export const BOUNCES_MAX = 0.05
/** Fewer mails than this say nothing about the share. */
export const BOUNCES_FROM = 20

/** The address takes no mail: nothing goes there again, and a shop with nothing else leaves the list. */
export async function bounced(threadId: string, words: string): Promise<void> {
  const t = await markThread(threadId, 'failed', 'bounced')
  if (!t) return
  await outreachPool().query(`UPDATE outreach_mails SET error = $2 WHERE id = (SELECT id FROM outreach_mails WHERE thread_id = $1 AND claimed_at IS NOT NULL ORDER BY step DESC LIMIT 1)`, [threadId, words.slice(0, 300)])
  if (t.test) return
  await blockMail(t.address, 'bounced', 'outreach_mail')
  const r = await outreachPool().query(`UPDATE outreach_shops SET status = 'dropped', updated_at = now() WHERE email = $1 AND phone IS NULL AND status = 'found' RETURNING id`, [t.address])
  if (r.rows.length) await recordEvent(null, 'shops_dropped', { actor: 'system', data: { ids: r.rows.map(x => x.id), count: r.rows.length, bounced: true } })
  await holdIfTooMany()
}

/** They marked it as spam or threatened us: that is a no, and it counts against us. */
export async function complained(threadId: string): Promise<void> {
  const t = await markThread(threadId, 'stopped', 'complaint')
  if (!t || t.test) return
  await saysNo({ emails: [t.address] }, { as: 'complaint', why: 'complaint', source: 'outreach_mail', actor: 'business' })
  await holdIfTooMany()
}

async function holdIfTooMany(): Promise<void> {
  const r = await outreachPool().query(
    `WITH since AS (
       SELECT GREATEST(now() - make_interval(days => $1::int), COALESCE((SELECT counts_from FROM outreach_mail_settings WHERE id = 1), '-infinity'::timestamptz)) AS at
     )
     SELECT count(*) FILTER (WHERE t.reason = 'bounced' AND t.ended_at > since.at)::int AS bounced, count(*) FILTER (WHERE t.reason = 'complaint' AND t.ended_at > since.at)::int AS complaints,
            (SELECT count(*)::int FROM outreach_mails m JOIN outreach_mail_threads x ON x.id = m.thread_id, since WHERE NOT x.is_test AND m.claimed_at > since.at) AS sent
       FROM outreach_mail_threads t, since WHERE NOT t.is_test`,
    [WINDOW_DAYS]
  )
  const { bounced: back, complaints, sent } = r.rows[0] as { bounced: number; complaints: number; sent: number }
  if (complaints >= COMPLAINTS_MAX) await stopMails('complaints', { complaints, sent })
  else if (sent >= BOUNCES_FROM && back / sent > BOUNCES_MAX) await stopMails('bounces', { bounced: back, sent })
}
