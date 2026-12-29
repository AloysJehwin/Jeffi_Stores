import { outreachPool } from './db'
import { callSimulatorOn, injectChange, voiceServiceUrl } from './voice-client'

// A change to their site, told to the call they are on while it is made: voice-service keeps them company with it and
// says a change is done only on change_applied. The site build records the events (build/wishes.ts).

export const CHANGE_KINDS: ReadonlySet<string> = new Set(['change_requested', 'change_started', 'change_applied', 'change_failed'])

export type ChangeNews = { event: string; changeId: string; asked?: string; what?: string; label?: string; seconds?: number; took?: number; reason?: string; partly?: boolean }

const str = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined)
const secs = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined)
const opt = <K extends string, V>(k: K, v: V | undefined) => (v === undefined ? {} : { [k]: v }) as { [P in K]?: V }

/** The event as voice-service reads it; null for any other kind, or one without its change id. */
export function changeNews(kind: string, data: unknown): ChangeNews | null {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const changeId = str(d.change_id, 100)
  if (!CHANGE_KINDS.has(kind) || !changeId) return null
  return {
    event: kind,
    changeId,
    ...opt('asked', str(d.asked, 300)),
    ...opt('what', str(d.what, 20)),
    ...opt('label', str(d.label, 80)),
    ...opt('seconds', secs(d.seconds)),
    ...opt('took', secs(d.took)),
    ...opt('reason', str(d.reason, 200)),
    ...opt('partly', d.partly === true ? true : undefined),
  }
}

/** The call they are on now: answered and not ended. */
async function liveCall(contactId: string): Promise<string | null> {
  const r = await outreachPool().query(
    `SELECT id FROM outreach_calls WHERE contact_id = $1 AND answered_at IS NOT NULL AND ended_at IS NULL AND created_at > now() - interval '1 hour'
      ORDER BY created_at DESC LIMIT 1`,
    [contactId]
  )
  return (r.rows[0]?.id as string | undefined) ?? null
}

const committed = async (contactId: string, kind: string, changeId: string) =>
  (await outreachPool().query(`SELECT 1 FROM outreach_events WHERE contact_id = $1 AND kind = $2 AND data->>'change_id' = $3 LIMIT 1`, [contactId, kind, changeId])).rows.length > 0

// A build may record the event inside a transaction: it is told once others can see it, so a change rolled back is never said.
export const WAITS_MS = [0, 300, 1000, 2500]
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
// In the order they happened: a change is never done before it started.
const chains = new Map<string, Promise<unknown>>()

/** Tells the live call, if any, about this change, after the ones before it. Never throws; false when nothing was told. */
export function carryChange(contactId: string, kind: string, data: unknown, wait: (ms: number) => Promise<unknown> = sleep): Promise<boolean> {
  const news = changeNews(kind, data)
  if (!news || !voiceServiceUrl() || callSimulatorOn()) return Promise.resolve(false)
  const told = (chains.get(contactId) ?? Promise.resolve()).then(async () => {
    const callId = await liveCall(contactId)
    if (!callId) return false
    for (const ms of WAITS_MS) {
      if (ms) await wait(ms)
      if (await committed(contactId, kind, news.changeId)) return injectChange(callId, news)
    }
    return false
  }).catch(() => false)
  chains.set(contactId, told)
  void told.then(() => { if (chains.get(contactId) === told) chains.delete(contactId) })
  return told
}
