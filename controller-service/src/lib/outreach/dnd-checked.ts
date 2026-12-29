import { outreachPool } from './db'
import { recordEvent } from './events'
import { normalizePhone } from './phone'

// A person clears a number for advertising calls: the shop agreed to a call, or they checked it against the DND list.
// Its contacts become clear with the time; who said so and which of the two stay on a `dnd_checked` event. A number on
// the list stays refused, tick or not.

export const DND_EVIDENCE = ['consent', 'checked'] as const
export type DndEvidence = (typeof DND_EVIDENCE)[number]
export type DndStanding = 'clear' | 'dnd' | 'unknown'

export const isDndEvidence = (v: unknown): v is DndEvidence => (DND_EVIDENCE as readonly unknown[]).includes(v)

export class DndRefusedError extends Error {}

/** Where each number stands: on the list on any contact wins; clear only when every contact of it is; else unknown. */
export async function dndStanding(phones: string[]): Promise<Map<string, DndStanding>> {
  const out = new Map<string, DndStanding>()
  const e164 = [...new Set(phones.map(p => normalizePhone(p)).filter((p): p is string => !!p))]
  for (const p of e164) out.set(p, 'unknown')
  if (!e164.length) return out
  const r = await outreachPool().query(
    `SELECT phone, bool_or(dnd_status = 'dnd') AS dnd, bool_and(dnd_status = 'clear') AS clear FROM outreach_contacts WHERE phone = ANY($1) GROUP BY phone`,
    [e164]
  )
  for (const row of r.rows as { phone: string; dnd: boolean; clear: boolean }[]) out.set(row.phone, row.dnd ? 'dnd' : row.clear ? 'clear' : 'unknown')
  return out
}

/** On the list through any contact of the number, whichever list or program this one came from: no call goes to it. */
export async function onDndList(contact: { phone: string; dnd_status?: string | null }): Promise<boolean> {
  if (contact.dnd_status === 'dnd') return true
  const r = await outreachPool().query(`SELECT 1 FROM outreach_contacts WHERE phone = $1 AND dnd_status = 'dnd' LIMIT 1`, [contact.phone])
  return !!r?.rows?.length
}

/** The admin's name as the console shows it, for the contact page; null when unknown. */
async function nameOf(adminId: string): Promise<string | null> {
  const r = await outreachPool()
    .query(`SELECT COALESCE(NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email) AS name FROM admins a LEFT JOIN users u ON u.id = a.user_id WHERE a.id::text = $1`, [adminId])
    .catch(() => null)
  return (r?.rows[0]?.name as string | null | undefined) ?? null
}

/** Marks every contact of the number clear, checked now, and keeps who said so and why. Returns the contacts marked. */
export async function markDndChecked(phone: string, evidence: DndEvidence, actor: { id?: string | null; label: string }, now: Date = new Date()): Promise<string[]> {
  const e164 = normalizePhone(phone)
  if (!e164) throw new DndRefusedError('Not a valid mobile number')
  if (!isDndEvidence(evidence)) throw new DndRefusedError('Say how the number was cleared: the shop agreed to a call, or it was checked')
  const pool = outreachPool()
  const listed = await pool.query(`SELECT 1 FROM outreach_contacts WHERE phone = $1 AND dnd_status = 'dnd' LIMIT 1`, [e164])
  if (listed.rows.length) throw new DndRefusedError('This number is on the do-not-disturb list, so it is not called')
  const r = await pool.query(`UPDATE outreach_contacts SET dnd_status = 'clear', dnd_checked_at = $2, updated_at = now() WHERE phone = $1 AND dnd_status <> 'dnd' RETURNING id`, [e164, now])
  const ids = (r.rows as { id: string }[]).map(x => x.id)
  const by = (actor.id ? await nameOf(actor.id) : null) ?? actor.label
  for (const id of ids) await recordEvent(id, 'dnd_checked', { actor: actor.label, data: { evidence, by, byId: actor.id ?? null } })
  return ids
}
