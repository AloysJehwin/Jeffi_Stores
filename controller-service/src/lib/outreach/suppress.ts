import { outreachPool } from './db'
import { recordEvent } from './events'
import { normalizePhone } from './phone'
import { RESTORABLE, transition } from './state'
import type { ContactStatus, OutreachContact, OutreachSuppression } from './types'

export async function isSuppressed(phone: string): Promise<boolean> {
  const e164 = normalizePhone(phone)
  if (!e164) return false
  const r = await outreachPool().query(`SELECT 1 FROM outreach_suppressions WHERE phone = $1`, [e164])
  return (r.rowCount ?? r.rows.length) > 0
}

export async function suppressedAmong(phones: string[]): Promise<Set<string>> {
  if (!phones.length) return new Set()
  const r = await outreachPool().query(`SELECT phone FROM outreach_suppressions WHERE phone = ANY($1)`, [phones])
  return new Set(r.rows.map((x: { phone: string }) => x.phone))
}

export async function listSuppressions(opts: { q?: string; page?: number; pageSize?: number } = {}): Promise<{ rows: OutreachSuppression[]; total: number }> {
  const pageSize = Math.min(Math.max(opts.pageSize ?? 50, 1), 200)
  const page = Math.max(opts.page ?? 1, 1)
  const q = opts.q?.trim()
  const params: unknown[] = q ? [`%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`] : []
  const w = q ? 'WHERE phone LIKE $1' : ''
  const pool = outreachPool()
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT s.*, (SELECT count(*)::int FROM outreach_contacts c WHERE c.phone = s.phone AND c.status = ANY('{${RESTORABLE.join(',')}}')) AS contacts
         FROM outreach_suppressions s ${w.replace('phone', 's.phone')} ORDER BY s.created_at DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params
    ),
    pool.query(`SELECT count(*)::int AS n FROM outreach_suppressions ${w}`, params),
  ])
  return { rows: rows.rows, total: count.rows[0]?.n ?? 0 }
}

/** Adds the number to the suppression list and moves every live contact on it to `suppressed`. Honoured immediately. */
export async function addSuppression(
  phoneRaw: string,
  opts: { reason?: string | null; source?: string | null; actor: string }
): Promise<{ phone: string; contactsSuppressed: number } | null> {
  const phone = normalizePhone(phoneRaw)
  if (!phone) return null
  const pool = outreachPool()
  await pool.query(
    `INSERT INTO outreach_suppressions (phone, reason, source) VALUES ($1,$2,$3)
     ON CONFLICT (phone) DO UPDATE SET reason = COALESCE(EXCLUDED.reason, outreach_suppressions.reason), source = COALESCE(EXCLUDED.source, outreach_suppressions.source)`,
    [phone, opts.reason ?? null, opts.source ?? null]
  )
  const live = await pool.query(`SELECT id, status FROM outreach_contacts WHERE phone = $1 AND status <> 'suppressed'`, [phone])
  let n = 0
  for (const c of live.rows as { id: string; status: ContactStatus }[]) {
    await transition(c, 'suppressed', {
      actor: opts.actor,
      data: { reason: opts.reason ?? null, source: opts.source ?? null },
      set: { opted_out_at: new Date() },
    })
    n++
  }
  await recordEvent(null, 'suppression_added', { actor: opts.actor, data: { phone, reason: opts.reason ?? null, source: opts.source ?? null } })
  return { phone, contactsSuppressed: n }
}

/** Removes the number from the list. Contacts already suppressed stay so until restored (restoreNumber / restoreContact). */
export async function removeSuppression(phoneRaw: string, actor: string): Promise<boolean> {
  const phone = normalizePhone(phoneRaw)
  if (!phone) return false
  const r = await outreachPool().query(`DELETE FROM outreach_suppressions WHERE phone = $1`, [phone])
  if (!r.rowCount) return false
  await recordEvent(null, 'suppression_removed', { actor, data: { phone } })
  return true
}

export class RestoreRefusedError extends Error {
  constructor(public code: 'suppressed' | 'dnd', message: string) {
    super(message)
    this.name = 'RestoreRefusedError'
  }
}

type Restorable = Pick<OutreachContact, 'id' | 'phone' | 'status' | 'dnd_status'>

/**
 * An admin takes a contact back: `lift` also removes its number from the suppression list. The opt-out is cleared and
 * the contact is queued with fresh attempts. The DND registry still wins.
 */
export async function restoreContact(contact: Restorable, opts: { actor: string; note?: string | null; lift?: boolean }): Promise<OutreachContact> {
  if (contact.status === 'dnd' || contact.dnd_status === 'dnd') throw new RestoreRefusedError('dnd', 'This number is on the DND registry, so it cannot be called')
  if (await isSuppressed(contact.phone)) {
    if (!opts.lift) throw new RestoreRefusedError('suppressed', 'This number is on the suppression list. Restore the contact, or remove the number under Suppressions first.')
    await removeSuppression(contact.phone, opts.actor)
  }
  return transition(contact, 'queued', {
    actor: opts.actor,
    restore: true,
    data: { note: opts.note ?? null, restored: RESTORABLE.includes(contact.status) },
    set: { attempts: 0, next_attempt_at: new Date(), opted_out_at: null },
  })
}

/** After the number came off the list: queue again every suppressed or opted-out contact on it (not DND). */
export async function restoreNumber(phoneRaw: string, actor: string): Promise<number> {
  const phone = normalizePhone(phoneRaw)
  if (!phone) return 0
  const r = await outreachPool().query(
    `SELECT id, phone, status, dnd_status FROM outreach_contacts WHERE phone = $1 AND status = ANY($2) AND dnd_status IS DISTINCT FROM 'dnd'`,
    [phone, [...RESTORABLE]]
  )
  let n = 0
  for (const c of r.rows as Restorable[]) {
    await restoreContact(c, { actor })
    n++
  }
  return n
}
