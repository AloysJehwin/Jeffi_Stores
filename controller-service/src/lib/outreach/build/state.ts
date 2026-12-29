import { randomUUID } from 'crypto'
import { outreachPool, type Queryable } from '../db'
import { ContactNotFoundError } from '../state'
import type { OutreachContact } from '../types'

// The build's own state on the contact (outreach_contacts.extra.build), changed only under the contact's row lock, so
// two pods agree on whether a generation runs: at most one runs per contact, and a brief that changes meanwhile
// queues one follow-up, never more.

export interface BuildState {
  state: 'idle' | 'running' | 'done' | 'failed'
  runId?: string
  startedAt?: string
  finishedAt?: string
  /** A follow-up waits for the running generation. */
  queued?: boolean
  /** Full generations started for this contact. */
  builds: number
  /** wordsHash of the brief the latest run wrote the words from. */
  hash?: string
  /** When the first full generation finished: publish needs it. */
  builtAt?: string
  lastMs?: number
  error?: string
  /** They said yes to going live while it was still being designed: publish and send the links when it finishes. */
  publishWhenReady?: boolean
  /** The site AI is down: the design waits and the preview stays the ready-made sketch, which can go live as it is. */
  waitingOnAi?: boolean
  /** The words wait for a person to speak (the call answered, or a chat): the ready-made page can go out as it is. */
  wordsWait?: boolean
  /** The texts a person asked for on the call (word keys): a later run of the words keeps them. */
  ownWords?: string[]
  /** The theme the sketch wears (style.palette). */
  theme?: string
  callLanguage?: string
  /** Wishes for the whole page (build/wishes.ts): each waits for the design run that carries it and ends with it. */
  wishes?: Wish[]
}

/** One change asked for; `runId` once a design run carries it. */
/** The kind of change a wish is, as the call names it. */
export type WishKind = 'photo' | 'text' | 'look' | 'section' | 'detail'
export interface Wish { id: string; asked: string; at: string; what?: WishKind; label?: string; seconds?: number; runId?: string; partly?: boolean }
/** An event a wish is owed, in the order to record. */
export type WishNote = { kind: 'change_started' | 'change_applied' | 'change_failed'; wish: Wish; reason?: string }

/** Waiting wishes join the run that starts (told once); those of a run that died go on with it, already told. */
export function joinWishes(b: BuildState): { next: BuildState; told?: WishNote[] } {
  if (!b.wishes?.length) return { next: b }
  const told = b.wishes.filter(w => !w.runId).map(wish => ({ kind: 'change_started' as const, wish }))
  return { next: { ...b, wishes: b.wishes.map(w => ({ ...w, runId: b.runId })) }, ...(told.length ? { told } : {}) }
}

/** The error kept while the site AI is down (the wording of ai-status's AI_UNAVAILABLE_MESSAGE; kept here so this file stays free of the AI client). */
export const WAITING_ON_AI_ERROR = 'AI site generation isn’t available right now.'

/** Full generations per contact (the first plus follow-ups); past it, brief changes only update the details. */
export const MAX_BUILDS = 3
/** A run that has not finished in this long died with its process. */
export const RUN_STALE_MS = 12 * 60_000

const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

export function readBuild(extra: unknown): BuildState {
  const b = rec(rec(extra).build)
  return { ...(b as Partial<BuildState>), state: (['idle', 'running', 'done', 'failed'] as const).find(s => s === b.state) ?? 'idle', builds: Number(b.builds) || 0 }
}

export const isRunning = (b: BuildState, now = Date.now()) => b.state === 'running' && !!b.startedAt && now - Date.parse(b.startedAt) < RUN_STALE_MS

export type RunPlan = { action: 'start' | 'queue' | 'none'; next: BuildState; told?: WishNote[] }

/** What the agent can rely on: a design running, a finished AI design, or the ready-made sketch (no AI design yet, none running). */
export type DesignState = 'designing' | 'ready' | 'sketch'
export const designOf = (b: BuildState, now = Date.now()): DesignState => (isRunning(b, now) ? 'designing' : b.builtAt ? 'ready' : 'sketch')

/**
 * What a brief with `hash` does to the build: start a generation, queue one behind the running one, or nothing.
 * `aiDown` (the site AI is known down) never starts a doomed run: with no design yet the build waits on the AI instead.
 */
export function planRun(b: BuildState, hash: string, now = Date.now(), aiDown = false, maxBuilds = MAX_BUILDS): RunPlan {
  const running = isRunning(b, now)
  const none = { action: 'none' as const, next: b }
  // The same brief again: nothing new to design, unless the last try failed (then it is tried again).
  if (b.hash === hash && (running || b.state === 'done' || b.queued)) return none
  if (running) return b.queued || b.builds >= maxBuilds ? none : { action: 'queue', next: { ...b, queued: true } }
  if (aiDown) return b.builtAt ? none : { action: 'none', next: { ...b, state: 'failed', waitingOnAi: true, error: WAITING_ON_AI_ERROR } }
  if (b.builds >= maxBuilds) return none
  const at = new Date(now).toISOString()
  return { action: 'start', ...joinWishes({ ...b, state: 'running', runId: randomUUID(), startedAt: at, queued: false, builds: b.builds + 1, hash, error: undefined, waitingOnAi: undefined }) }
}

/**
 * A run ended. Null when another run has taken over; else the state to write and whether the same run goes on with a
 * queued follow-up (from `hash`, the brief as it is now).
 */
export function finishRun(b: BuildState, runId: string, r: { ok: boolean; ms: number; error?: string; aiDown?: boolean }, hash: string, now = Date.now()): { next: BuildState; again: boolean; told?: WishNote[] } | null {
  if (b.runId !== runId) return null
  const at = new Date(now).toISOString()
  const builtAt = r.ok ? (b.builtAt ?? at) : b.builtAt
  // A run that failed because the site AI is down is refunded: it never designed anything, so it does not count.
  const down = !r.ok && !!r.aiDown
  const builds = down ? Math.max(0, b.builds - 1) : b.builds
  const base = { ...b, builds, builtAt, lastMs: r.ms, waitingOnAi: down && !builtAt ? true : undefined, ...(r.ok ? { error: undefined } : { error: (r.error ?? 'failed').slice(0, 300) }) }
  // The run's wishes end with it; the waiting ones go on with the follow-up, or end here when none comes.
  const ended: WishNote[] = (b.wishes ?? []).filter(w => w.runId === runId).map(wish => (r.ok ? { kind: 'change_applied', wish } : { kind: 'change_failed', wish, reason: (r.error ?? 'failed').slice(0, 300) }))
  const waiting = (b.wishes ?? []).filter(w => w.runId !== runId)
  if (!down && b.queued && builds < MAX_BUILDS && hash !== b.hash) {
    const j = joinWishes({ ...base, state: 'running', queued: false, startedAt: at, builds: builds + 1, hash, wishes: waiting.length ? waiting : undefined })
    return { next: j.next, again: true, ...withTold([...ended, ...(j.told ?? [])]) }
  }
  const why = down ? 'the site AI is down' : builds >= MAX_BUILDS ? 'no more designs on this call' : 'no design carried it'
  const dropped: WishNote[] = waiting.map(wish => ({ kind: 'change_failed', wish, reason: why }))
  return { next: { ...base, state: r.ok ? 'done' : 'failed', queued: false, finishedAt: at, wishes: undefined }, again: false, ...withTold([...ended, ...dropped]) }
}

const withTold = (t: WishNote[]) => (t.length ? { told: t } : {})

/** fn with the contact's row locked; its extra writes commit together. */
export async function withContact<T>(contactId: string, fn: (c: OutreachContact, tx: Queryable) => Promise<T>): Promise<T> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    const r = await client.query(`SELECT * FROM outreach_contacts WHERE id = $1 FOR UPDATE`, [contactId])
    if (!r.rows[0]) throw new ContactNotFoundError(contactId)
    const out = await fn(r.rows[0] as OutreachContact, client)
    await client.query('COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** Replaces the given top-level keys of the contact's extra (brief, build), leaving the rest. */
export async function writeExtra(db: Queryable, contactId: string, patch: Record<string, unknown>, set: { showcaseSiteId?: string } = {}): Promise<void> {
  await db.query(
    `UPDATE outreach_contacts SET extra = COALESCE(extra, '{}'::jsonb) || $2::jsonb, showcase_site_id = COALESCE($3::uuid, showcase_site_id), updated_at = now() WHERE id = $1`,
    [contactId, JSON.stringify(patch), set.showcaseSiteId ?? null]
  )
}
