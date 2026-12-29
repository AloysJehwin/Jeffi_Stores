import 'server-only'
import { outreachPool } from '../db'
import { footText } from './compose'
import { MAILS_PAGE_SIZE, type MailDetail, type MailList, type MailRow, type MailState } from './model'
import { mailSettings } from './settings'

// The mails to businesses as the console shows them. Reading only.

/** Several values of one field are an or. */
export interface MailFilter {
  state?: MailState[]
  country?: string[]
  /** Only the ones to test addresses. */
  test?: boolean
  q?: string
  page?: number
  pageSize?: number
}

// A run that is gone has no page to open.
const ROWS = `SELECT t.*, m.sent, m.steps, r.id AS open_run FROM outreach_mail_threads t LEFT JOIN workflow_runs r ON r.id = t.run_id
  CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE x.sent_at IS NOT NULL)::int AS sent, count(*)::int AS steps FROM outreach_mails x WHERE x.thread_id = t.id) m`

const iso = (d: unknown) => (d == null ? null : new Date(d as string).toISOString())
const toRow = (r: Record<string, any>): MailRow => ({
  id: r.id, address: r.address, name: r.name, country: r.country, state: r.state, reason: r.reason, test: r.is_test, sent: r.sent, steps: r.steps, lastAt: iso(r.updated_at) as string,
  runId: r.open_run, workflowId: r.workflow_id,
})

/** What waits for a person first, then the last that moved. */
export async function listMails(f: MailFilter = {}): Promise<MailList> {
  const pageSize = Math.min(Math.max(f.pageSize ?? MAILS_PAGE_SIZE, 1), 200)
  const page = Math.max(f.page ?? 1, 1)
  const params: unknown[] = []
  const where = ['true']
  const oneOf = (column: string, values: string[] | undefined) => {
    if (values?.length) where.push(`${column} = ANY($${params.push(values)}::text[])`)
  }
  oneOf('t.state', f.state)
  oneOf('t.country', f.country)
  if (f.test) where.push('t.is_test')
  const q = f.q?.trim()
  if (q) {
    const like = `$${params.push(`%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`)}`
    where.push(`(t.name ILIKE ${like} OR t.address ILIKE ${like})`)
  }
  const w = where.join(' AND ')
  const db = outreachPool()
  const [rows, count] = await Promise.all([
    db.query(`${ROWS} WHERE ${w} ORDER BY (t.state = 'draft') DESC, t.updated_at DESC, t.id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params),
    db.query(`SELECT count(*)::int AS n FROM outreach_mail_threads t WHERE ${w}`, params),
  ])
  return { rows: rows.rows.map(toRow), total: count.rows[0]?.n ?? 0, page, pageSize }
}

export async function mailDetail(id: string): Promise<MailDetail | null> {
  const db = outreachPool()
  const [thread, mails, settings] = await Promise.all([
    db.query(`${ROWS} WHERE t.id = $1`, [id]),
    db.query(`SELECT step, subject, body, after_days, due_at, sent_at, error FROM outreach_mails WHERE thread_id = $1 ORDER BY step`, [id]),
    mailSettings(),
  ])
  const t = thread.rows[0]
  if (!t) return null
  return {
    ...toRow(t),
    foundOn: t.found_on, seenOn: t.seen_on, previewUrl: t.preview_url, answer: t.answer, repliedAt: iso(t.replied_at), conversationId: t.conversation_id, createdAt: iso(t.created_at) as string,
    check: t.address_check && { role: !!t.address_check.role, free: !!t.address_check.free, mailHost: t.address_check.mailHost ?? null, checkedAt: t.address_check.checkedAt },
    mails: mails.rows.map(m => ({ step: m.step, subject: m.subject, body: m.body, afterDays: m.after_days, dueAt: iso(m.due_at), sentAt: iso(m.sent_at), error: m.error })),
    // Whoever opens the real link stops the mails.
    foot: footText(t.found_on, settings, '[…]'),
  }
}
