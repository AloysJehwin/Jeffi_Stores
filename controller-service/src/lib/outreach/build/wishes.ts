import { randomUUID } from 'crypto'
import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import type { Wish, WishKind, WishNote } from './state'

// Each change asked for is told honestly, once each and in order: change_requested (change_id, asked: their words),
// change_started when work on it begins (what: its kind, label: a few words, seconds: how long it usually takes), then
// change_applied once the page the link shows has it, or change_failed with the reason in plain words. One for the
// whole page waits in the build state for the design run that carries it (state.ts joinWishes, finishRun).

/** How long a change of each kind usually takes, in seconds: what the call can say while it is done. */
export const USUAL_SECONDS: Record<WishKind, number> = { detail: 2, look: 3, photo: 15, section: 20, text: 15 }

export const newWish = (asked: string, now = Date.now()): Wish => ({ id: randomUUID(), asked, at: new Date(now).toISOString() })

/** The wish as one kind of change to one part of the page; `seconds` when it takes longer than its kind usually does. */
export const asWish = (w: Wish, what: WishKind, label: string, seconds?: number): Wish => ({ ...w, what, label, ...(seconds ? { seconds } : {}) })

type Told = 'change_requested' | WishNote['kind']

export function wishData(kind: Told, w: Wish, extra?: Record<string, unknown>, now = Date.now()) {
  const base = { change_id: w.id, asked: w.asked }
  if (kind === 'change_requested') return { ...base, ...extra }
  const part = { ...(w.what ? { what: w.what } : {}), ...(w.label ? { label: w.label } : {}) }
  if (kind === 'change_started') return { ...base, ...part, seconds: w.seconds ?? USUAL_SECONDS[w.what ?? 'text'], ...extra }
  return { ...base, ...part, took: Math.max(0, Math.round((now - Date.parse(w.at)) / 1000)), ...(w.partly ? { partly: true } : {}), ...extra }
}

export async function tellWish(contactId: string, kind: Told, w: Wish, extra?: Record<string, unknown>, db?: Queryable): Promise<void> {
  await recordEvent(contactId, kind, { actor: 'build', data: wishData(kind, w, extra) }, db)
}

export async function tellWishes(contactId: string, told: WishNote[] | undefined, db?: Queryable): Promise<void> {
  for (const t of told ?? []) await tellWish(contactId, t.kind, t.wish, t.reason ? { reason: t.reason } : undefined, db)
}

/** A wish done at once: started and ended together. */
export async function endWish(contactId: string, w: Wish, ok: boolean, extra?: Record<string, unknown>, db?: Queryable): Promise<void> {
  await tellWish(contactId, 'change_started', w, undefined, db)
  await tellWish(contactId, ok ? 'change_applied' : 'change_failed', w, extra, db)
}

/** An open wish: `usual` once started (how long it usually takes), `waited` seconds since it was asked. */
export type OpenWish = { id: string; asked: string; what?: WishKind; label?: string; started: boolean; usual?: number; waited: number }

const KINDS = ['change_requested', 'change_started', 'change_applied', 'change_failed']

/** Wishes asked in the last hours and not ended, in the order asked: what the call can say is being done. */
export async function openWishes(contactId: string, hours = 3, now = Date.now()): Promise<OpenWish[]> {
  const r = await outreachPool().query(
    `SELECT kind, data, created_at FROM outreach_events WHERE contact_id = $1 AND kind = ANY($2) AND created_at > now() - make_interval(hours => $3) ORDER BY id`,
    [contactId, KINDS, hours]
  )
  const open = new Map<string, Omit<OpenWish, 'waited'> & { at: number }>()
  for (const { kind, data, created_at } of r.rows as { kind: string; data: Record<string, unknown> | null; created_at: string | Date }[]) {
    const id = typeof data?.change_id === 'string' ? data.change_id : ''
    const w = open.get(id)
    if (kind === 'change_requested' && id) open.set(id, { id, asked: String(data?.asked ?? ''), started: false, at: new Date(created_at).getTime() })
    else if (w && kind === 'change_started') open.set(id, { ...w, started: true, what: data?.what as WishKind, label: String(data?.label ?? ''), usual: Number(data?.seconds) || undefined })
    else if (w) open.delete(id)
  }
  return [...open.values()].map(({ at, ...w }) => ({ ...w, waited: Math.max(0, Math.round((now - at) / 1000)) }))
}
