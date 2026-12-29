import 'server-only'
import { FROM_CONTACT, FROM_SHOP_LIST } from '@controller/lib/store-preview/refusal'
import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import { normalizePhone } from '../phone'
import { MAIL_LOG } from './model'

// Deleting what we hold of a business on request: its entry on the shop list, its store previews, the mails to it with
// their runs and logs. What stays is the map's reference, so that it is not found again, and its no, so that nobody
// contacts it.

export interface Business {
  contactId?: string
  phone?: string | null
  email?: string | null
}

/** Runs inside the caller's transaction. Answers in Support stay there, as every conversation does. */
export async function eraseBusiness(db: Queryable, who: Business): Promise<void> {
  const phone = who.phone ? normalizePhone(who.phone) ?? who.phone : null
  const email = who.email?.trim().toLowerCase() || null
  const shops = await db.query(
    `UPDATE outreach_shops SET status = 'dropped', name = '', city = NULL, address = NULL, phone = NULL, email = NULL, website = NULL, social = NULL, hours = NULL, seen_note = NULL, seen_by = NULL,
            seen_at = NULL, updated_at = now()
      WHERE phone = $1 OR email = $2 OR id IN (SELECT shop_id FROM outreach_mail_threads WHERE address = $2 AND NOT is_test) RETURNING id::text AS id`,
    [phone, email]
  )
  const refs = shops.rows.map(r => r.id as string)
  await db.query(`DELETE FROM store_previews WHERE (source = $1 AND source_ref = ANY($2::text[])) OR (source = $3 AND source_ref = $4)`, [FROM_SHOP_LIST, refs, FROM_CONTACT, who.contactId ?? null])
  const threads = await db.query(`DELETE FROM outreach_mail_threads WHERE address = $1 OR shop_id::text = ANY($2::text[]) RETURNING id::text AS id, run_id`, [email, refs])
  await db.query(`DELETE FROM email_logs WHERE entity_type = $1 AND entity_id = ANY($2::text[])`, [MAIL_LOG, threads.rows.map(r => r.id)])
  await db.query(`DELETE FROM workflow_runs WHERE id = ANY($1::uuid[])`, [threads.rows.map(r => r.run_id)])
  if (!email) return
  // Runs that ended before a mail was written have no thread.
  await db.query(`DELETE FROM workflow_runs WHERE subject_type = 'none' AND position($1 IN lower(COALESCE(context->'trigger'->>'data', ''))) > 0`, [email])
  // The typed rows the runs started from; an emptied one cannot start again.
  await db.query(
    `UPDATE workflow_executions SET inputs = (SELECT jsonb_agg(CASE WHEN position($1 IN lower(x::text)) > 0 THEN '{}'::jsonb ELSE x END ORDER BY i) FROM jsonb_array_elements(inputs) WITH ORDINALITY AS t(x, i))
      WHERE jsonb_typeof(inputs) = 'array' AND position($1 IN lower(inputs::text)) > 0`,
    [email]
  )
}

/** For a business that is no contact, by the mails to it. False when there are none. */
export async function eraseThread(id: string, actor: string): Promise<boolean> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    const r = await client.query(`SELECT t.address, s.phone FROM outreach_mail_threads t LEFT JOIN outreach_shops s ON s.id = t.shop_id WHERE t.id = $1 FOR UPDATE OF t`, [id])
    const t = r.rows[0] as { address: string; phone: string | null } | undefined
    if (t) await eraseBusiness(client, { phone: t.phone, email: t.address })
    await client.query('COMMIT')
    if (t) await recordEvent(null, 'mails_erased', { actor })
    return !!t
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}
