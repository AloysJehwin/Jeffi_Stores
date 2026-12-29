import 'server-only'
import { randomBytes } from 'node:crypto'
import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import type { SubjectType } from '../workflows/types'
import { mailSettings } from './settings'
import { DOMAIN_CHECK_DAYS, OPEN_STATES, TEXT_DAYS, type AddressCheck, type EndReason, type MailState } from './model'

// The mails of one business, from the draft to how it ended (outreach_mail_threads, outreach_mails). The row is the truth;
// the workflow step that waits on it only hears that something happened, and reads it here.

/** The custom event a waiting step hears; its key is the thread's token. */
export const MAIL_EVENT = 'mail.outreach'

export interface NewThread {
  address: string
  name: string
  country: string
  zone: string
  shopId: string | null
  foundOn: string | null
  seenOn: string | null
  check: AddressCheck | null
  previewUrl: string | null
  test: boolean
  waitDays: number
  run: { id: string; key: string; workflowId: string }
  /** The first mail, then the follow-ups with the days after the one before. */
  mails: { subject: string; body: string; afterDays: number }[]
}

export interface Thread {
  id: string
  token: string
  address: string
  name: string
  state: MailState
  reason: EndReason | null
  test: boolean
  shopId: string | null
  previewUrl: string | null
  answer: string | null
  conversationId: string | null
}

const toThread = (r: Record<string, any>): Thread => ({
  id: r.id, token: r.token, address: r.address, name: r.name, state: r.state, reason: r.reason, test: r.is_test, shopId: r.shop_id, previewUrl: r.preview_url, answer: r.answer,
  conversationId: r.conversation_id,
})

async function one(which: string, params: unknown[]): Promise<Thread | null> {
  const r = await outreachPool().query(`SELECT * FROM outreach_mail_threads ${which} LIMIT 1`, params)
  return r.rows[0] ? toThread(r.rows[0]) : null
}
export const threadOfRun = (runId: string, key: string) => one('WHERE run_id = $1 AND run_key = $2', [runId, key])
export const threadByToken = (token: string) => one('WHERE token = $1', [token])
/** By the ids of our mails that an answer names. */
export const threadByMessage = (messageIds: string[]) => one('WHERE id = (SELECT thread_id FROM outreach_mails WHERE message_id = ANY($1::text[]) LIMIT 1)', [messageIds])
/** The last one written to at this address. */
export const threadByAddress = (address: string) => one(`WHERE address = $1 AND state NOT IN ('draft', 'queued') ORDER BY is_test, created_at DESC`, [address])

/** Ends that left without a mail sent and without a no: the business may be written to after all. */
const UNSENT = ['staff', 'run_ended', 'not_released', 'not_sent']

/** Writes the drafts. Null when this business has got a mail before; a step that runs again after a crash gets its own back. */
export async function createThread(t: NewThread): Promise<Thread | null> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    if (!t.test)
      await client.query(
        `DELETE FROM outreach_mail_threads t WHERE (t.address = $1 OR t.shop_id = $2::uuid) AND NOT t.is_test AND t.reason = ANY($3::text[])
            AND NOT EXISTS (SELECT 1 FROM outreach_mails m WHERE m.thread_id = t.id AND m.claimed_at IS NOT NULL)`,
        [t.address, t.shopId, UNSENT]
      )
    const r = await client.query(
      `INSERT INTO outreach_mail_threads (token, address, name, country, zone, shop_id, found_on, seen_on, address_check, preview_url, is_test, wait_days, run_id, run_key, workflow_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15) ON CONFLICT DO NOTHING RETURNING *`,
      [
        randomBytes(16).toString('hex'), t.address, t.name, t.country, t.zone, t.shopId, t.foundOn, t.seenOn, t.check && JSON.stringify(t.check), t.previewUrl, t.test, t.waitDays,
        t.run.id, t.run.key, t.run.workflowId,
      ]
    )
    const row = r.rows[0]
    if (row)
      await client.query(
        `INSERT INTO outreach_mails (thread_id, step, subject, body, after_days)
         SELECT $1, x.i - 1, x.m->>'subject', x.m->>'body', (x.m->>'afterDays')::int FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS x(m, i)`,
        [row.id, JSON.stringify(t.mails)]
      )
    await client.query('COMMIT')
    if (row) return toThread(row)
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
  return threadOfRun(t.run.id, t.run.key)
}

export class MailsError extends Error {
  status = 409
  constructor(public code: 'off' | 'not_live' | 'not_draft') {
    super(`Mails refused (${code})`)
    this.name = 'MailsError'
  }
}

/** A person has read them: they go out in their turn, the follow-ups with them. How many. */
export async function releaseThreads(ids: string[], actor: string, now = new Date()): Promise<number> {
  const s = await mailSettings()
  if (s.mode === 'draft') throw new MailsError('off')
  const r = await outreachPool().query(
    `WITH go AS (
       UPDATE outreach_mail_threads SET state = 'queued', released_by = $2, updated_at = $4 WHERE id = ANY($1::uuid[]) AND state = 'draft' AND (is_test OR $3::boolean) RETURNING id
     ), due AS (
       UPDATE outreach_mails m SET due_at = $4 FROM go WHERE m.thread_id = go.id AND m.step = 0 RETURNING 1
     ) SELECT count(*)::int AS n FROM go`,
    [ids, actor, s.mode === 'live', now]
  )
  const n: number = r.rows[0]?.n ?? 0
  if (!n) throw new MailsError(s.mode === 'live' ? 'not_draft' : 'not_live')
  await recordEvent(null, 'mails_released', { actor, data: { ids, count: n } })
  return n
}

/** New words for a draft; a released one stays as it was read. */
export async function editDraft(id: string, mails: { step: number; subject: string; body: string }[], actor: string): Promise<void> {
  const r = await outreachPool().query(
    `UPDATE outreach_mails m SET subject = x.subject, body = x.body FROM jsonb_to_recordset($2::jsonb) AS x(step int, subject text, body text), outreach_mail_threads t
      WHERE m.thread_id = $1 AND m.step = x.step AND t.id = m.thread_id AND t.state = 'draft'`,
    [id, JSON.stringify(mails)]
  )
  if (!r.rowCount) throw new MailsError('not_draft')
  await recordEvent(null, 'mail_edited', { actor, data: { id } })
}

/** Ends what is still open and tells the waiting workflows. How many. */
export async function endThreads(who: { ids: string[] } | { addresses: string[] }, state: Exclude<MailState, 'draft' | 'queued' | 'sent'>, reason: EndReason | null): Promise<number> {
  const [where, list] = 'ids' in who ? ['id = ANY($1::uuid[])', who.ids] : ['address = ANY($1::text[]) AND NOT is_test', who.addresses]
  if (!list.length) return 0
  const r = await outreachPool().query(
    `UPDATE outreach_mail_threads SET state = $2::text, reason = $3, ended_at = now(), updated_at = now() WHERE ${where} AND state = ANY($4::text[]) RETURNING token, run_id`,
    [list, state, reason, OPEN_STATES]
  )
  await wake(r.rows as Waiting[])
  return r.rows.length
}

/** Keeps what they wrote. One that comes late still counts as an answer. */
export async function noteAnswer(id: string, text: string, conversationId: string | null): Promise<void> {
  await outreachPool().query(
    `UPDATE outreach_mail_threads SET answer = $2, replied_at = COALESCE(replied_at, now()), conversation_id = COALESCE($3::uuid, conversation_id),
            state = CASE WHEN state = 'no_answer' THEN 'replied' ELSE state END, updated_at = now() WHERE id = $1`,
    [id, text, conversationId]
  )
}

/** Something that counts whenever it comes, after the end too. Null when it was known. */
export async function markThread(id: string, state: 'failed' | 'stopped', reason: 'bounced' | 'complaint'): Promise<Thread | null> {
  const r = await outreachPool().query(
    `UPDATE outreach_mail_threads SET state = $2::text, reason = $3::text, ended_at = now(), updated_at = now() WHERE id = $1 AND reason IS DISTINCT FROM $3::text RETURNING *`,
    [id, state, reason]
  )
  if (!r.rows[0]) return null
  await wake(r.rows as Waiting[])
  return toThread(r.rows[0])
}

export interface Waiting {
  token: string
  run_id: string
}

/** A lost call is no harm: the step looks at the row by itself after some days. */
export async function wake(ended: Waiting[], db: Queryable = outreachPool()): Promise<void> {
  if (!ended.length) return
  try {
    const { emitWorkflowEvent } = await import('../workflows/engine')
    const runs = await db.query(`SELECT id, subject_type, subject_id FROM workflow_runs WHERE id = ANY($1::uuid[])`, [ended.map(t => t.run_id)])
    const byId = new Map((runs.rows as { id: string; subject_type: SubjectType; subject_id: string | null }[]).map(r => [r.id, r]))
    for (const t of ended) {
      const run = byId.get(t.run_id)
      if (run) await emitWorkflowEvent({ kind: 'custom', subjectType: run.subject_type, subjectId: run.subject_id, data: { name: MAIL_EVENT, key: t.token }, dedupeKey: `${MAIL_EVENT}:${t.token}` })
    }
  } catch (e) {
    console.error('[outreach mails] a workflow was not told:', e instanceof Error ? e.message : e)
  }
}

/** Deletes the words of old ones and old answers of name servers. That we wrote to a business stays: nobody gets a second first mail. */
export async function sweepMails(): Promise<number> {
  const db = outreachPool()
  await db.query(`UPDATE outreach_mails m SET subject = '', body = '' FROM outreach_mail_threads t WHERE t.id = m.thread_id AND m.body <> '' AND t.ended_at < now() - make_interval(days => $1::int)`, [TEXT_DAYS])
  await db.query(`DELETE FROM outreach_mail_domains WHERE checked_at < now() - make_interval(days => $1::int)`, [DOMAIN_CHECK_DAYS])
  const r = await db.query(
    `UPDATE outreach_mail_threads SET answer = NULL, seen_on = NULL, address_check = NULL WHERE ended_at < now() - make_interval(days => $1::int) AND (answer IS NOT NULL OR seen_on IS NOT NULL OR address_check IS NOT NULL)`,
    [TEXT_DAYS]
  )
  return r.rowCount ?? 0
}
