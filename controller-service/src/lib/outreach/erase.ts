import { outreachPool, type Queryable } from './db'
import { maskPhone } from './agent/guards'
import { RECORDING_KEY } from './call-events'
import { normalizePhone } from './phone'
import { publicCopies, uploadKeys } from './public-copies'
import { deleteRuns } from './workflows/run-rows'

// Deleting a contact's data on request: the contact with everything that hangs on it (calls, messages, events,
// agent runs and tasks, jobs), its workflow runs, memory and inbox events, the staff bells about it, its runs or its
// calls, the typed execution rows that carry its number, its Showcase on ecom (the site with its leads, sessions and
// preview links, its studio session, its analytics events, its billing line ended) and the files only it used (call
// recordings, the site's uploaded pictures, what they sent on WhatsApp and the copies made of it). The ecom owner account
// stays, and so does the number's suppression entry, so we never call someone who asked us not to. Refused while a call is
// live, or when the site is paid up (unless the number is one of the program's test numbers) or has a custom domain.

export class EraseRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EraseRefusedError'
  }
}

export interface EraseResult {
  siteDeleted: boolean
  /** Executions its number was taken out of, or deleted when no row was left. */
  executions: number
  recordings: number
  images: number
  /** Files they sent on WhatsApp, kept under the contact (reply-files.ts). */
  files: number
}

// What hangs on a contact and a site. Named here, not left to the foreign keys: a release adds none, so live may lack them.
const OF_CONTACT = ['outreach_agent_tasks', 'outreach_agent_runs', 'outreach_jobs', 'outreach_messages', 'outreach_events', 'outreach_calls']
const OF_SITE = ['showcase_leads', 'showcase_preview_tokens', 'showcase_site_revisions', 'showcase_translations', 'showcase_events', 'showcase_sessions', 'site_studio_sessions']

const testNumber = async (phone: string): Promise<boolean> => (await import('./workflows/test-numbers')).isTestRecipient(phone)

async function dropRows(db: Queryable, tables: string[], column: 'contact_id' | 'site_id', id: string): Promise<void> {
  for (const t of tables) await db.query(`DELETE FROM ${t} WHERE ${column} = $1`, [id])
}

/** Deletes the contact and its Showcase; null when there is no such contact. */
export async function eraseContact(contactId: string, actor: string): Promise<EraseResult | null> {
  const client = await outreachPool().connect()
  let recordings: string[] = []
  let images: string[] = []
  let siteDeleted = false
  let executions = 0
  let phone = ''
  try {
    await client.query('BEGIN')
    // Executions before the contact: one being started holds its row while its runs upsert this contact.
    const held = await executionsHolding(client, contactId)
    const c = (await client.query(`SELECT id, phone, showcase_site_id FROM outreach_contacts WHERE id = $1 FOR UPDATE`, [contactId])).rows[0]
    if (!c) {
      await client.query('ROLLBACK')
      return null
    }
    phone = c.phone
    const refuse = async (msg: string) => {
      await client.query('ROLLBACK')
      throw new EraseRefusedError(msg)
    }
    const liveCall = await client.query(
      `SELECT 1 FROM outreach_calls WHERE contact_id = $1 AND status IN ('queued', 'ringing', 'in_progress') AND ended_at IS NULL AND created_at > now() - interval '30 minutes' LIMIT 1`,
      [contactId]
    )
    if (liveCall.rowCount) await refuse('A call to this contact is live. Delete the data once it ends.')
    const calls = (await client.query(`SELECT id, recording_key FROM outreach_calls WHERE contact_id = $1`, [contactId])).rows
    recordings = calls.map(r => r.recording_key as string | null).filter((k): k is string => !!k && RECORDING_KEY.test(k))
    images = await publicCopies(contactId, client)

    const siteId: string | null = c.showcase_site_id
    const shared = siteId && (await client.query(`SELECT 1 FROM outreach_contacts WHERE showcase_site_id = $1 AND id <> $2 LIMIT 1`, [siteId, contactId])).rowCount
    const s = siteId && !shared ? (await client.query(`SELECT id, paid_until, content, page, theme, business FROM showcase_sites WHERE id = $1 FOR UPDATE`, [siteId])).rows[0] : null
    if (s) {
      // A paid site stays until the customer cancels it; one of our test numbers (Executions › test numbers) takes its paid test site with it.
      if (s.paid_until && new Date(s.paid_until).getTime() > Date.now() && !(await testNumber(c.phone)))
        await refuse(`The site is paid up to ${new Date(s.paid_until).toISOString().slice(0, 10)}. Cancel it in the customer's ecom account first.`)
      const domain = await client.query(`SELECT domain FROM tenant_custom_domains WHERE showcase_site_id = $1 LIMIT 1`, [s.id])
      if (domain.rowCount) await refuse(`The site is on the custom domain ${domain.rows[0].domain}. Remove the domain in ecom first.`)
      images = [...new Set([...images, ...uploadKeys(s.content, s.page, s.theme, s.business)])]
      await dropRows(client, OF_SITE, 'site_id', s.id)
      await client.query(`UPDATE tenant_domain_orders SET showcase_site_id = NULL, updated_at = now() WHERE showcase_site_id = $1`, [s.id])
      await client.query(
        `UPDATE billing_lines SET status = 'ended', ends_at = COALESCE(ends_at, now()), updated_at = now() WHERE kind = 'showcase_site' AND ref = $1 AND status <> 'ended'`,
        [s.id]
      )
      await client.query(`DELETE FROM showcase_sites WHERE id = $1`, [s.id])
      siteDeleted = true
    }
    // Workflow runs hold the contact's call transcripts and messages; no FK reaches them.
    const runs = await deleteRuns(
      client,
      `(subject_type = 'contact' AND subject_id = $1) OR id IN (SELECT workflow_run_id FROM outreach_calls WHERE contact_id = $2::uuid AND workflow_run_id IS NOT NULL)`,
      [contactId, contactId]
    )
    // Its staff bells: a step's entity_id starts with its run's id, others link to the contact, a run or a call. Whole ids only.
    await client.query(
      `DELETE FROM admin_notifications WHERE split_part(entity_id, ':', 1) = ANY($1::text[]) OR substring(link from '^/(?:workflows/contacts|workflows/runs|outreach/calls)/([^/?#]+)') = ANY($1::text[])`,
      [[contactId, ...runs, ...calls.map(r => String(r.id))]]
    )
    await client.query(`DELETE FROM workflow_memory WHERE subject_type = 'contact' AND subject_id = $1`, [contactId])
    await client.query(`DELETE FROM workflow_events WHERE subject_type = 'contact' AND subject_id = $1`, [contactId])
    // Run again and a repeat start from these rows, and the run upserts the contact back.
    executions = await scrubExecutions(client, held, normalizePhone(phone) ?? phone)
    await dropRows(client, OF_CONTACT, 'contact_id', contactId)
    await client.query(`DELETE FROM outreach_contacts WHERE id = $1`, [contactId])
    // Pictures another site still shows are kept.
    if (images.length) {
      const used = await client.query(
        `SELECT k FROM unnest($1::text[]) AS k WHERE EXISTS (SELECT 1 FROM showcase_sites WHERE concat_ws(' ', content::text, page::text, theme::text, business::text) LIKE '%' || k || '%')`,
        [images]
      )
      const keep = new Set(used.rows.map(r => r.k as string))
      images = images.filter(k => !keep.has(k))
    }
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
  const removed = await removeFiles(recordings, images)
  const files = await eraseSentFiles(contactId)
  console.info(`[outreach] ${actor} deleted contact ${contactId} (${maskPhone(phone)})${siteDeleted ? ' and its Showcase' : ''}; executions cleared ${executions}; files removed ${removed.recordings + removed.images + files}`)
  return { siteDeleted, executions, ...removed, files }
}

type InputRow = Record<string, unknown>
type Skip = { row: number } & Record<string, unknown>
export interface HeldExecution {
  id: string
  inputs: unknown
  started: unknown
  total: unknown
  skipped: unknown
  skipped_count: unknown
}

/** Typed-row executions whose rows may carry the contact's number (digits match; scrubRows decides), locked. */
async function executionsHolding(client: Queryable, contactId: string): Promise<HeldExecution[]> {
  const r = await client.query(
    `SELECT e.id, e.inputs, e.started, e.total, e.skipped, e.skipped_count FROM workflow_executions e, outreach_contacts c
      WHERE c.id = $1 AND COALESCE(e.source->>'kind', 'rows') <> 'list' AND length(regexp_replace(c.phone, '[^0-9]', '', 'g')) >= 10
        AND regexp_replace(e.inputs::text, '[^0-9]', '', 'g') LIKE '%' || right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) || '%'
      FOR UPDATE OF e`,
    [contactId]
  )
  return r.rows as HeldExecution[]
}

const carries = (row: unknown, phone: string) =>
  !!row && typeof row === 'object' && Object.values(row as InputRow).some(v => (typeof v === 'string' || typeof v === 'number') && normalizePhone(v) === phone)

/** The execution without the rows that carry the phone; started, total and the skipped list (by row index) follow. Null when no row does. */
export function scrubRows(e: Omit<HeldExecution, 'id'>, phone: string): { inputs: InputRow[]; started: number; total: number; skipped: Skip[]; skippedCount: number } | null {
  const rows = Array.isArray(e.inputs) ? (e.inputs as InputRow[]) : []
  const gone = new Set(rows.flatMap((r, i) => (carries(r, phone) ? [i] : [])))
  if (!gone.size) return null
  const before = (n: number) => [...gone].filter(i => i < n).length
  const skipped = Array.isArray(e.skipped) ? (e.skipped as Skip[]) : []
  const kept = skipped.filter(s => !gone.has(s.row)).map(s => ({ ...s, row: s.row - before(s.row) }))
  const started = Number(e.started) || 0
  return {
    inputs: rows.filter((_, i) => !gone.has(i)),
    started: Math.max(started - before(started), 0),
    total: Math.max((Number(e.total) || 0) - gone.size, 0),
    skipped: kept,
    skippedCount: Math.max((Number(e.skipped_count) || 0) - (skipped.length - kept.length), 0),
  }
}

/** Takes the number out of the held executions; one left with no row is deleted. How many changed. */
async function scrubExecutions(client: Queryable, held: HeldExecution[], phone: string): Promise<number> {
  let n = 0
  for (const e of held) {
    const s = scrubRows(e, phone)
    if (!s) continue
    n++
    if (!s.inputs.length) await client.query(`DELETE FROM workflow_executions WHERE id = $1`, [e.id])
    else
      await client.query(`UPDATE workflow_executions SET inputs = $2, started = $3, total = $4, skipped = $5, skipped_count = $6 WHERE id = $1`, [
        e.id,
        JSON.stringify(s.inputs),
        s.started,
        s.total,
        JSON.stringify(s.skipped),
        s.skippedCount,
      ])
  }
  return n
}

/** After the commit: the files they sent and their folder. What fails here goes with the hourly clean-up (workflows/retention.ts). */
async function eraseSentFiles(contactId: string): Promise<number> {
  try {
    return await (await import('./reply-files')).eraseKeptFiles(contactId)
  } catch (e) {
    console.warn('[outreach] erase: sent files not removed yet:', (e as Error)?.message)
    return 0
  }
}

/** Best effort, after the commit. A picture left behind still opens for who has its link, so the log names it. */
async function removeFiles(recordings: string[], images: string[]): Promise<{ recordings: number; images: number }> {
  if (!recordings.length && !images.length) return { recordings: 0, images: 0 }
  const s3 = await import('@/lib/shared/s3')
  const run = async (keys: string[], del: (k: string) => Promise<void>) => {
    const done = await Promise.allSettled(keys.map(del))
    done.forEach((r, i) => r.status === 'rejected' && console.warn(`[outreach] erase: ${keys[i]} was not removed:`, (r.reason as Error)?.message))
    return done.filter(r => r.status === 'fulfilled').length
  }
  return { recordings: await run(recordings, s3.deletePlatformObject), images: await run(images, s3.deleteObjectKey) }
}
