import { withContact } from './build/state'
import { outreachPool } from './db'
import { recordEvent } from './events'
import { isSuppressed } from './suppress'
import type { OutreachContact } from './types'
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

/** Recorded when a change's end went on after its call: one change_id is never sent or told twice. */
const AFTER_CALL = 'change_after_call'
const OUTCOMES: ReadonlySet<string> = new Set(['change_applied', 'change_failed'])
/** voice-service's end reason after its "needs a bit longer, I'll WhatsApp you" line (work.py). */
const SLOW_END = 'work_slow'
// An end that lands while that line is said is never told on the call: how long to watch it end (30 s if they talk over it, then the upload).
export const END_WAITS_MS = [2000, 3000, 5000, 10000, 10000, 15000]

type AskedOn = { id: string; language: string | null; live: boolean }

/** The call the change was asked on: answered, and not ended when it was asked. Null for one asked on WhatsApp. */
async function askedOn(contactId: string, changeId: string): Promise<AskedOn | null> {
  const r = await outreachPool().query(
    `SELECT c.id, c.language, c.ended_at IS NULL AND c.created_at > now() - interval '1 hour' AS live
       FROM outreach_events e
       JOIN outreach_calls c ON c.contact_id = e.contact_id AND c.answered_at <= e.created_at AND (c.ended_at IS NULL OR c.ended_at >= e.created_at) AND c.created_at > e.created_at - interval '1 hour'
      WHERE e.contact_id = $1 AND e.kind = 'change_requested' AND e.data->>'change_id' = $2
      ORDER BY c.answered_at DESC LIMIT 1`,
    [contactId, changeId]
  )
  const row = r.rows[0]
  return row ? { id: row.id, language: row.language ?? null, live: !!row.live } : null
}

/** True when the call, still on, ends behind the "needs longer" line within the waits. */
async function endsSlow(callId: string, wait: (ms: number) => Promise<unknown>): Promise<boolean> {
  for (const ms of END_WAITS_MS) {
    await wait(ms)
    const r = await outreachPool().query(
      `SELECT c.ended_at IS NULL AND c.created_at > now() - interval '1 hour' AS live,
              (SELECT e.data->>'endReason' FROM outreach_events e WHERE e.call_id = c.id AND e.kind = 'call_ended' ORDER BY e.id DESC LIMIT 1) AS why
         FROM outreach_calls c WHERE c.id = $1`,
      [callId]
    )
    const row = r.rows[0]
    if (!row) return false
    if (!row.live && row.why) return row.why === SLOW_END
  }
  return false
}

// Opted out, suppressed, or said no since asking: no link, and no bell for the team.
const stopped = async (c: Pick<OutreachContact, 'status' | 'opted_out_at' | 'phone'>) =>
  !!c.opted_out_at || c.status === 'opted_out' || c.status === 'suppressed' || c.status === 'not_interested' || (await isSuppressed(c.phone))

/** Takes the change's end under the contact's lock, which also waits out a build's transaction; null if taken already, rolled back, or they may not be reached. */
async function claim(contactId: string, kind: string, changeId: string, callId: string, asked?: string): Promise<OutreachContact | null> {
  return withContact(contactId, async (c, tx) => {
    if (await stopped(c)) return null
    const r = await tx.query(`SELECT kind FROM outreach_events WHERE contact_id = $1 AND kind = ANY($2) AND data->>'change_id' = $3`, [contactId, [kind, AFTER_CALL], changeId])
    const kinds = new Set((r.rows as { kind: string }[]).map(x => x.kind))
    if (!kinds.has(kind) || kinds.has(AFTER_CALL)) return null
    await recordEvent(c.id, AFTER_CALL, { callId, actor: 'build', data: { change_id: changeId, outcome: kind, asked } }, tx)
    return c
  })
}

/** The site link again, as sendLink sends it: the live site once up, else a fresh preview link. One that may not go is kept on the timeline with why. */
async function linkAgain(c: OutreachContact, call: AskedOn, changeId: string): Promise<'link' | null> {
  const held = async (reason: string) => {
    await recordEvent(c.id, 'change_link_held', { callId: call.id, actor: 'build', data: { change_id: changeId, reason } })
    return null
  }
  const [{ getProgramState }, { isTestNumber, mayReach }, { settingsProgram }, { sendQuota }, { effectiveLimits }] = await Promise.all([
    import('./program-state'), import('./reach'), import('./agent/runtime'), import('./agent/guards'), import('./agent/limits'),
  ])
  const state = await getProgramState(settingsProgram(c)).catch(() => null)
  if (!mayReach(state, c.phone)) return held('program_disabled')
  if (!isTestNumber(state, c.phone) && (await sendQuota(c.id, 'template', effectiveLimits(), new Date()))) return held('template_limit')
  const [{ isUp, siteOf }, { advance, liveUrlOf }, { startDraft }, { sendTemplate }] = await Promise.all([
    import('./agent/site-state'), import('./agent/tools/common'), import('./build'), import('./build/publish-links'),
  ])
  const site = await siteOf(c)
  const live = isUp(c, site)
  const language = call.language || c.language || 'en'
  // As sendLink: startDraft is idempotent and mints a fresh preview link.
  const url = live ? liveUrlOf(site) : c.showcase_site_id ? await startDraft(c.id, { businessName: c.business_name, language }).then(d => d.previewUrl, () => null) : null
  if (!url) return held('no_link')
  const sent = await sendTemplate(c.id, { template: live ? 'site_live' : 'preview_ready', url, language, actor: 'build', callId: call.id })
  if (!sent.ok) return held(sent.reason)
  if (!live) await advance(c.id, 'preview_sent', call.id, undefined, 'build').catch(() => null)
  return 'link'
}

/** The team's bell for a change that failed after its call, worded as the other outreach bells (agent/tools/team.ts). */
async function teamBell(c: OutreachContact, call: AskedOn, changeId: string, d: Record<string, unknown>): Promise<'team' | null> {
  const [{ createAdminNotification }, { nameOf }, { maskPhone }] = await Promise.all([import('@/lib/shared/admin-notify'), import('./lead-facts'), import('./agent/guards')])
  const who = nameOf(c) || c.owner_name || maskPhone(c.phone)
  const asked = str(d.asked, 300)
  const why = str(d.reason, 200)?.replace(/[.\s]+$/, '')
  const told = await createAdminNotification({
    type: 'outreach_change_failed',
    category: 'support',
    title: `Change failed after a call: ${who}`,
    message: `They asked for ${asked ? `"${asked}"` : 'a change'} on the call, and it could not be made${why ? `: ${why}` : ''}. They are waiting for the finished page.`,
    link: `/outreach/calls/${call.id}`,
    entityType: 'outreach_change',
    entityId: changeId,
    severity: 'warning',
  })
  return told ? 'team' : null
}

/** Once the call a change was asked on is over: applied, the site link again on WhatsApp (sent before or not); failed, the team's bell. Once per change; never throws. */
export async function afterCall(contactId: string, kind: string, data: unknown, wait: (ms: number) => Promise<unknown> = sleep): Promise<'link' | 'team' | null> {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const changeId = str(d.change_id, 100)
  if (!OUTCOMES.has(kind) || !changeId) return null
  try {
    const call = await askedOn(contactId, changeId)
    if (!call || (call.live && !(await endsSlow(call.id, wait)))) return null
    const c = await claim(contactId, kind, changeId, call.id, str(d.asked, 300))
    if (!c) return null
    return kind === 'change_applied' ? await linkAgain(c, call, changeId) : await teamBell(c, call, changeId, d)
  } catch (e) {
    console.warn(`[outreach] change ${changeId} after its call, contact ${contactId}: ${(e as Error)?.message}`)
    return null
  }
}
