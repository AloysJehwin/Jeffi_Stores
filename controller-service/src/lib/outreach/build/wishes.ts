import { randomUUID } from 'crypto'
import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import type { Wish, WishNote } from './state'

// Each change asked for is told honestly, once each and in order: change_requested, change_started when work on it
// begins, then change_applied or change_failed. Every event has change_id, what (their words), label (the part of the
// page) and seconds since it was asked. One for the whole page waits in the build state for the design run that
// carries it (state.ts joinWishes, finishRun).

export const newWish = (what: string, now = Date.now()): Wish => ({ id: randomUUID(), what, label: 'site', at: new Date(now).toISOString() })

export function wishData(w: Wish, extra?: Record<string, unknown>, now = Date.now()) {
  return { change_id: w.id, what: w.what, label: w.label, seconds: Math.max(0, Math.round((now - Date.parse(w.at)) / 1000)), ...(w.partly ? { partly: true } : {}), ...extra }
}

export async function tellWish(contactId: string, kind: 'change_requested' | WishNote['kind'], w: Wish, extra?: Record<string, unknown>, db?: Queryable): Promise<void> {
  await recordEvent(contactId, kind, { actor: 'build', data: wishData(w, extra) }, db)
}

export async function tellWishes(contactId: string, told: WishNote[] | undefined, db?: Queryable): Promise<void> {
  for (const t of told ?? []) await tellWish(contactId, t.kind, t.wish, t.error ? { error: t.error } : undefined, db)
}

/** A wish done at once: started and ended together. */
export async function endWish(contactId: string, w: Wish, ok: boolean, extra?: Record<string, unknown>, db?: Queryable): Promise<void> {
  await tellWish(contactId, 'change_started', w, undefined, db)
  await tellWish(contactId, ok ? 'change_applied' : 'change_failed', w, extra, db)
}

export type OpenWish = { id: string; what: string; label: string; started: boolean; seconds: number }

const KINDS = ['change_requested', 'change_started', 'change_applied', 'change_failed']

/** Wishes asked in the last hours and not ended, in the order asked: what the call can say is being done. */
export async function openWishes(contactId: string, hours = 3, now = Date.now()): Promise<OpenWish[]> {
  const r = await outreachPool().query(
    `SELECT kind, data, created_at FROM outreach_events WHERE contact_id = $1 AND kind = ANY($2) AND created_at > now() - make_interval(hours => $3) ORDER BY id`,
    [contactId, KINDS, hours]
  )
  const open = new Map<string, { id: string; what: string; label: string; started: boolean; asked: number }>()
  for (const { kind, data, created_at } of r.rows as { kind: string; data: Record<string, unknown> | null; created_at: string | Date }[]) {
    const id = typeof data?.change_id === 'string' ? data.change_id : ''
    const w = open.get(id)
    if (kind === 'change_requested' && id) open.set(id, { id, what: String(data?.what ?? ''), label: String(data?.label ?? 'site'), started: false, asked: new Date(created_at).getTime() })
    else if (w && kind === 'change_started') open.set(id, { ...w, started: true, label: String(data?.label ?? w.label) })
    else if (w) open.delete(id)
  }
  return [...open.values()].map(({ asked, ...w }) => ({ ...w, seconds: Math.max(0, Math.round((now - asked) / 1000)) }))
}
