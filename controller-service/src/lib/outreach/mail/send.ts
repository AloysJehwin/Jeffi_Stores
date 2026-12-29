import 'server-only'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { renewPreview } from '@controller/lib/store-preview/store'
import { outreachPool, type Queryable } from '../db'
import { OPEN_RUN_STATUSES } from '../workflows/types'
import { composeMail } from './compose'
import { DRAFT_DAYS, MAIL_LOG, OPEN_STATES, type MailSettings } from './model'
import { refusedAmong, saysNo } from './no-contact'
import { bounced } from './returns'
import { mailSettings, missing, outreachMailbox, stopMails } from './settings'
import { endThreads } from './threads'
import { openNow } from './zones'

// Sends what is due, one mail at a time and never one twice. A mail to a business leaves only while live sending is on,
// inside the daily limit, some minutes after the one before, in the working hours of its place, while its workflow still
// runs and nobody said no. A test address gets its mails at once, and a day of waiting passes in a minute.

const LOCK = 'outreach_mail'
const DAY_MS = 86_400_000
const MINUTE_MS = 60_000
const PER_PASS = 10
/** A mail taken this long ago and never settled: the server went down while sending, so it may have gone. */
const LOST_MINUTES = 15
const AGAIN_MINUTES = 30
const TRIES_MAX = 3

interface Due {
  id: string
  thread_id: string
  step: number
  subject: string
  body: string
  tries: number
  token: string
  address: string
  shop_phone: string | null
  found_on: string | null
  preview_url: string | null
  is_test: boolean
  wait_days: number
  /** The message id of the mail before. */
  after: string | null
}

export async function sendDue(now = new Date()): Promise<{ sent: number; ended: number }> {
  const ended = await endOverdue(now)
  const s = await mailSettings()
  let sent = 0
  if (s.mode === 'draft' || s.stopped) return { sent, ended }
  await settleLost(now)
  for (let i = 0; i < PER_PASS; i++) {
    const mail = await take(s, now)
    if (!mail) break
    if (await deliver(mail, s, now)) sent++
    else if ((await mailSettings()).stopped) break
  }
  return { sent, ended }
}

type Over = 'preview' | 'signed_up' | 'run_ended' | 'not_released' | 'no_answer'

/** Ends what needs no more mail: nobody answered in time, their preview is gone or a store of theirs, or nobody waits for it any more. */
async function endOverdue(now: Date): Promise<number> {
  const r = await outreachPool().query(
    `SELECT t.id, t.address, t.is_test, CASE WHEN p.removed_at IS NOT NULL THEN 'preview' WHEN p.taken_at IS NOT NULL THEN 'signed_up'
            WHEN r.id IS NULL OR r.status <> ALL($2::text[]) THEN 'run_ended' WHEN t.state = 'draft' THEN 'not_released' ELSE 'no_answer' END AS why
       FROM outreach_mail_threads t LEFT JOIN workflow_runs r ON r.id = t.run_id LEFT JOIN store_previews p ON p.token = right(t.preview_url, 22)
      WHERE t.state = ANY($1::text[]) AND (p.removed_at IS NOT NULL OR p.taken_at IS NOT NULL OR r.id IS NULL OR r.status <> ALL($2::text[])
         OR (t.state = 'sent' AND t.waits_until <= $3) OR (t.state = 'draft' AND t.created_at < $3::timestamptz - make_interval(days => $4::int)))`,
    [OPEN_STATES, OPEN_RUN_STATUSES, now, DRAFT_DAYS]
  )
  const over = r.rows as { id: string; address: string; is_test: boolean; why: Over }[]
  const ids = (why: Over) => over.filter(x => x.why === why).map(x => x.id)
  await endThreads({ ids: ids('preview') }, 'stopped', 'preview')
  for (const t of over) if (t.why === 'preview' && !t.is_test) await saysNo({ emails: [t.address] }, { as: 'manual', why: 'preview', source: 'store_preview', actor: 'shop' })
  await endThreads({ ids: ids('signed_up') }, 'replied', 'signed_up')
  await endThreads({ ids: ids('run_ended') }, 'stopped', 'run_ended')
  await endThreads({ ids: ids('not_released') }, 'stopped', 'not_released')
  await endThreads({ ids: ids('no_answer') }, 'no_answer', null)
  return over.length
}

async function settleLost(now: Date): Promise<void> {
  const r = await outreachPool().query(
    `SELECT m.id, m.thread_id, m.step, m.claimed_at, t.is_test, t.wait_days, t.preview_url FROM outreach_mails m JOIN outreach_mail_threads t ON t.id = m.thread_id
      WHERE m.sent_at IS NULL AND m.claimed_at < $1::timestamptz - make_interval(mins => $2::int) AND t.state IN ('queued', 'sent')`,
    [now, LOST_MINUTES]
  )
  for (const m of r.rows as (Due & { claimed_at: Date })[]) await went(m, null, new Date(m.claimed_at), 'unconfirmed')
}

/** The next mail that may leave now, marked as taken. One pass at a time asks, so two never take the last place of a day. */
async function take(s: MailSettings, now: Date): Promise<Due | null> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [LOCK])
    const live = s.mode === 'live' && !missing(s).length && (await placeLeft(client, s, now))
    const zones = live ? await openZones(client, now) : []
    const r = await client.query(
      `SELECT m.id, m.thread_id, m.step, m.subject, m.body, m.tries, t.token, t.address, s.phone AS shop_phone, t.found_on, t.preview_url, t.is_test, t.wait_days,
              (SELECT b.message_id FROM outreach_mails b WHERE b.thread_id = m.thread_id AND b.step < m.step ORDER BY b.step DESC LIMIT 1) AS after
         FROM outreach_mails m JOIN outreach_mail_threads t ON t.id = m.thread_id LEFT JOIN outreach_shops s ON s.id = t.shop_id
        WHERE m.due_at <= $1 AND m.claimed_at IS NULL AND t.state IN ('queued', 'sent') AND CASE WHEN t.is_test THEN t.address = ANY($2::text[]) ELSE t.zone = ANY($3::text[]) END
        ORDER BY t.is_test DESC, m.step DESC, m.due_at, t.created_at, m.id LIMIT 1`,
      [now, s.testAddresses, zones]
    )
    const mail = r.rows[0] as Due | undefined
    if (mail) await client.query(`UPDATE outreach_mails SET claimed_at = $2, tries = tries + 1, error = NULL WHERE id = $1`, [mail.id, now])
    await client.query('COMMIT')
    return mail ? { ...mail, tries: mail.tries + 1 } : null
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

async function placeLeft(db: Queryable, s: MailSettings, now: Date): Promise<boolean> {
  const r = await db.query(
    `SELECT count(*)::int AS n, max(m.claimed_at) AS last FROM outreach_mails m JOIN outreach_mail_threads t ON t.id = m.thread_id
      WHERE NOT t.is_test AND m.claimed_at > $1::timestamptz - interval '24 hours'`,
    [now]
  )
  const { n, last } = r.rows[0] as { n: number; last: Date | null }
  return n < s.dailyLimit && (!last || now.getTime() - new Date(last).getTime() >= s.gapMinutes * MINUTE_MS)
}

async function openZones(db: Queryable, now: Date): Promise<string[]> {
  const r = await db.query(`SELECT DISTINCT zone FROM outreach_mail_threads WHERE state IN ('queued', 'sent') AND NOT is_test`)
  return (r.rows as { zone: string }[]).map(x => x.zone).filter(z => openNow(z, now))
}

async function deliver(m: Due, s: MailSettings, now: Date): Promise<boolean> {
  if (!m.is_test && (await refusedAmong({ emails: [m.address], phones: [m.shop_phone] })).size) {
    await putBack(m.id, null, now)
    await endThreads({ ids: [m.thread_id] }, 'stopped', 'other_way')
    return false
  }
  const own = !!outreachMailbox()
  const mail = composeMail(
    { token: m.token, subject: m.subject, body: m.body, foundOn: m.found_on, previewUrl: m.preview_url, after: m.after },
    // The usual sender is not allowed to speak for the other domain.
    { fromName: s.fromName, fromAddress: own ? s.fromAddress : '', postalAddress: s.postalAddress }
  )
  let messageId: string | undefined
  try {
    ;({ messageId } = await sendAuditedMail({
      to: m.address, ...mail, replyHint: false, ...(own && { mailbox: 'outreach' as const }), kind: MAIL_LOG, entityType: MAIL_LOG, entityId: m.thread_id,
      metadata: { step: m.step, test: m.is_test },
    }))
  } catch (e) {
    return failed(m, e, now)
  }
  if (!messageId) return again(m, 'mail_off', now)
  await went(m, messageId, now, null)
  return true
}

/** On its way, or it may be: the next follow-up gets its day, after the last one the wait for an answer begins. */
async function went(m: Pick<Due, 'id' | 'thread_id' | 'step' | 'is_test' | 'wait_days' | 'preview_url'>, messageId: string | null, at: Date, error: string | null): Promise<void> {
  const db = outreachPool()
  const day = m.is_test ? MINUTE_MS : DAY_MS
  await db.query(`UPDATE outreach_mails SET sent_at = $2, message_id = $3, error = $4 WHERE id = $1`, [m.id, at, messageId?.replace(/^<|>$/g, '') ?? null, error])
  const next = await db.query(`UPDATE outreach_mails SET due_at = $3::timestamptz + after_days * make_interval(secs => $4::float8) WHERE thread_id = $1 AND step = $2 RETURNING id`, [
    m.thread_id, m.step + 1, at, day / 1000,
  ])
  await db.query(`UPDATE outreach_mail_threads SET state = 'sent', waits_until = $2, updated_at = now() WHERE id = $1 AND state IN ('queued', 'sent')`, [
    m.thread_id, next.rows.length ? null : new Date(at.getTime() + m.wait_days * day),
  ])
  // Its thirty days begin when they first hear of it.
  if (m.step === 0 && m.preview_url) await renewPreview(m.preview_url)
}

const putBack = (id: string, error: string | null, due: Date) => outreachPool().query(`UPDATE outreach_mails SET claimed_at = NULL, due_at = $2, error = $3 WHERE id = $1`, [id, due, error])

async function again(m: Due, error: string, now: Date): Promise<false> {
  await putBack(m.id, error, new Date(now.getTime() + AGAIN_MINUTES * MINUTE_MS))
  if (m.tries >= TRIES_MAX) await endThreads({ ids: [m.thread_id] }, 'failed', 'not_sent')
  return false
}

export interface SmtpError {
  code?: string
  /** The system's own code beneath it. */
  originalCode?: string
  command?: string
  responseCode?: number
  timeoutType?: string
  message?: string
}

/** recipient: this address is refused for good. mailbox: ours is. later: it never left. unknown: it may have left. */
export function whatFailed(e: SmtpError): 'recipient' | 'mailbox' | 'later' | 'unknown' {
  const code = e.responseCode ?? 0
  if (code >= 400 && code < 500) return 'later'
  if (e.code === 'EAUTH' || e.code === 'ENOAUTH') return 'mailbox'
  if (code >= 500) return e.command === 'RCPT TO' ? 'recipient' : 'mailbox'
  const before = ['EDNS', 'ETLS', 'EENVELOPE'].includes(e.code ?? '') || ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH'].includes(e.originalCode ?? '')
  return before || ['CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT'].includes(e.timeoutType ?? '') ? 'later' : 'unknown'
}

async function failed(m: Due, err: unknown, now: Date): Promise<boolean> {
  const e = (err ?? {}) as SmtpError
  const words = String(e.message ?? err).slice(0, 300)
  switch (whatFailed(e)) {
    case 'recipient':
      await bounced(m.thread_id, words)
      return false
    case 'mailbox':
      await putBack(m.id, words, now)
      await stopMails('mailbox', { error: words })
      return false
    case 'later':
      return again(m, words, now)
    default:
      await went(m, null, now, 'unconfirmed')
      return true
  }
}
