import { outreachPool } from './db'
import { maskPhone } from './agent/guards'
import { RECORDING_KEY } from './call-events'

// Deleting a contact's data on request: the contact with everything that cascades from it (calls, messages, events,
// agent runs and tasks, jobs), its Showcase on ecom (the site with its leads, sessions and preview links, its studio
// session, its analytics events, its billing line ended) and the files only it used (call recordings, the site's
// uploaded pictures). The ecom owner account stays, and so does the number's suppression entry, so we never call
// someone who asked us not to. Refused while a call is live, or when the site is paid up or has a custom domain.

export class EraseRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EraseRefusedError'
  }
}

export interface EraseResult {
  siteDeleted: boolean
  recordings: number
  images: number
}

const UPLOAD_KEY = /showcase\/[0-9a-f-]{36}\/(?:logo|service|work|avatar)-[0-9a-f-]{36}\.webp/g

/** The site's own uploaded pictures (showcase-builder/uploads.ts keys) found in its content. */
export function uploadKeys(...parts: unknown[]): string[] {
  const text = parts.map(p => (p == null ? '' : typeof p === 'string' ? p : JSON.stringify(p))).join('\n')
  return [...new Set(text.match(UPLOAD_KEY) ?? [])]
}

/** Deletes the contact and its Showcase; null when there is no such contact. */
export async function eraseContact(contactId: string, actor: string): Promise<EraseResult | null> {
  const client = await outreachPool().connect()
  let recordings: string[] = []
  let images: string[] = []
  let siteDeleted = false
  let phone = ''
  try {
    await client.query('BEGIN')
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
    recordings = (await client.query(`SELECT recording_key FROM outreach_calls WHERE contact_id = $1 AND recording_key IS NOT NULL`, [contactId])).rows
      .map(r => r.recording_key as string)
      .filter(k => RECORDING_KEY.test(k))

    const siteId: string | null = c.showcase_site_id
    const shared = siteId && (await client.query(`SELECT 1 FROM outreach_contacts WHERE showcase_site_id = $1 AND id <> $2 LIMIT 1`, [siteId, contactId])).rowCount
    const s = siteId && !shared ? (await client.query(`SELECT id, paid_until, content, page, theme, business FROM showcase_sites WHERE id = $1 FOR UPDATE`, [siteId])).rows[0] : null
    if (s) {
      if (s.paid_until && new Date(s.paid_until).getTime() > Date.now())
        await refuse(`The site is paid up to ${new Date(s.paid_until).toISOString().slice(0, 10)}. Cancel it in the customer's ecom account first.`)
      const domain = await client.query(`SELECT domain FROM tenant_custom_domains WHERE showcase_site_id = $1 LIMIT 1`, [s.id])
      if (domain.rowCount) await refuse(`The site is on the custom domain ${domain.rows[0].domain}. Remove the domain in ecom first.`)
      images = uploadKeys(s.content, s.page, s.theme, s.business)
      await client.query(`DELETE FROM site_studio_sessions WHERE site_id = $1`, [s.id])
      await client.query(`DELETE FROM showcase_events WHERE site_id = $1`, [s.id])
      await client.query(`UPDATE tenant_domain_orders SET showcase_site_id = NULL, updated_at = now() WHERE showcase_site_id = $1`, [s.id])
      await client.query(
        `UPDATE billing_lines SET status = 'ended', ends_at = COALESCE(ends_at, now()), updated_at = now() WHERE kind = 'showcase_site' AND ref = $1 AND status <> 'ended'`,
        [s.id]
      )
      await client.query(`DELETE FROM showcase_sites WHERE id = $1`, [s.id])
      siteDeleted = true
    }
    // Workflow runs hold the contact's call transcripts and messages (steps and logs cascade); no FK reaches them.
    await client.query(
      `DELETE FROM workflow_runs WHERE (subject_type = 'contact' AND subject_id = $1) OR id IN (SELECT workflow_run_id FROM outreach_calls WHERE contact_id = $2::uuid AND workflow_run_id IS NOT NULL)`,
      [contactId, contactId]
    )
    await client.query(`DELETE FROM workflow_memory WHERE subject_type = 'contact' AND subject_id = $1`, [contactId])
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
  console.info(`[outreach] ${actor} deleted contact ${contactId} (${maskPhone(phone)})${siteDeleted ? ' and its Showcase' : ''}; files removed ${removed.recordings + removed.images}`)
  return { siteDeleted, ...removed }
}

/** Best effort, after the commit: a file left behind is unreachable without its row. */
async function removeFiles(recordings: string[], images: string[]): Promise<{ recordings: number; images: number }> {
  if (!recordings.length && !images.length) return { recordings: 0, images: 0 }
  const s3 = await import('@/lib/shared/s3')
  const run = async (keys: string[], del: (k: string) => Promise<void>) => {
    const done = await Promise.allSettled(keys.map(del))
    for (const r of done) if (r.status === 'rejected') console.warn('[outreach] erase: a file was not removed:', (r.reason as Error)?.message)
    return done.filter(r => r.status === 'fulfilled').length
  }
  return { recordings: await run(recordings, s3.deletePlatformObject), images: await run(images, s3.deleteObjectKey) }
}
