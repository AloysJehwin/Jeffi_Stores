import { markWhatsAppRead } from '@/lib/shared/whatsapp'
import { detectLang } from '@/lib/support/translate'
import { outreachPool } from './db'
import { recordEvent } from './events'
import { findActiveByPhone } from './contacts'
import { handedOver, waitForEarlier } from './inbound-order'
import { normalizePhone } from './phone'
import { PROGRAM_OF } from './agent/types'
import { InvalidTransitionError, transition } from './state'
import { captureMode, isLead, recordInbound, sendOutreachText, waAudience } from './whatsapp'
import { runAgentTurn } from './agent/runtime'
import { OPT_OUT_CONFIRMATION } from './agent/wa-lines'
import type { OutreachBrief } from './build'
import { LANGUAGES, type OutreachContact, type OutreachLanguage } from './types'
import { replyKeys } from './workflows/ask-keys'
import { notKept, replyMediaFields, type InboundMediaRef, type ReplyContactCard, type ReplyLocation } from './reply-media'
import type { WaNumber } from './reply-files'

export { OPT_OUT_CONFIRMATION }

// WhatsApp from an owner the outreach program is talking to (interested…claimed, last 30 days). The webhook sends
// it here before the shopper bot and never forwards it on. STOP in any supported language opts out at once (one
// confirmation); anything else is an agent turn (agent/runtime.ts runAgentTurn) running the contact's skill, which
// replies in the owner's language inside the 24h window.

const ACTOR = 'outreach:whatsapp'

const clean = (s: string) =>
  s.normalize('NFC').replace(/[​-‍﻿]/g, '').replace(/[’‘`]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim()

// The whole message is one of these (Twilio's keywords and their equivalents).
const STOP_WORDS = [
  'stop', 'stopall', 'stop all', 'unsubscribe', 'cancel', 'end', 'quit', 'optout', 'opt out', 'opt-out',
  'बंद', 'बंद करो', 'बंद करें', 'band', 'band karo', 'stop karo', 'रुको',
  'நிறுத்து', 'நிறுத்தவும்', 'ఆపు', 'ఆపండి', 'ನಿಲ್ಲಿಸಿ', 'ನಿಲ್ಲಿಸು', 'നിർത്തുക', 'നിർത്തൂ',
  'थांबवा', 'थांबा', 'बंद करा', 'বন্ধ', 'বন্ধ করুন', 'বন্ধ করো', 'બંધ', 'બંધ કરો',
].map(clean)

// Anywhere in the message: asking us to stop messaging them.
const STOP_PHRASES = [
  'unsubscribe', "don't message", 'dont message', 'do not message', "don't text", 'do not text', 'stop messaging', 'stop sending',
  'stop texting', 'no more messages', "don't contact", 'dont contact', 'do not contact', 'remove my number', 'remove me from',
  'opt me out', "don't whatsapp", 'do not whatsapp', 'stop whatsapp',
  'मैसेज मत', 'मेसेज मत', 'संदेश मत', 'मैसेज न भेज', 'मैसेज बंद', 'मेसेज बंद', 'संदेश न भेज', 'संदेश बंद', 'परेशान मत',
  'message mat', 'msg mat', 'messages mat', 'message band karo', 'msg band karo', 'message na bhej', 'pareshan mat',
  'செய்தி அனுப்ப வேண்டாம்', 'மெசேஜ் அனுப்ப வேண்டாம்', 'மெசேஜ் வேண்டாம்', 'தொந்தரவு செய்ய வேண்டாம்',
  'మెసేజ్ చేయొద్దు', 'మెసేజ్ పంపవద్దు', 'సందేశాలు పంపవద్దు', 'మెసేజ్‌లు పంపవద్దు', 'ఇబ్బంది పెట్టవద్దు',
  'ಮೆಸೇಜ್ ಮಾಡಬೇಡಿ', 'ಮೆಸೇಜ್ ಕಳುಹಿಸಬೇಡಿ', 'ಸಂದೇಶ ಕಳುಹಿಸಬೇಡಿ', 'ತೊಂದರೆ ಕೊಡಬೇಡಿ',
  'മെസ്സേജ് അയക്കരുത്', 'മെസേജ് അയക്കരുത്', 'സന്ദേശം അയക്കരുത്', 'ശല്യപ്പെടുത്തരുത്',
  'मेसेज करू नका', 'मेसेज पाठवू नका', 'संदेश पाठवू नका', 'त्रास देऊ नका',
  'মেসেজ করবেন না', 'মেসেজ পাঠাবেন না', 'বার্তা পাঠাবেন না', 'বিরক্ত করবেন না',
  'મેસેજ ન કરો', 'મેસેજ ના કરો', 'સંદેશ ન મોકલો', 'મેસેજ ન મોકલો', 'હેરાન ન કરો',
].map(clean)

/** STOP / "don't message" / "unsubscribe" in any supported language. */
export function isOptOut(text: string): boolean {
  const t = clean(text)
  if (!t) return false
  const bare = t.replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
  return STOP_WORDS.includes(bare) || STOP_PHRASES.some(p => t.includes(p))
}

const isLang = (v: unknown): v is OutreachLanguage => typeof v === 'string' && (LANGUAGES as readonly string[]).includes(v)

/** The language to answer in: the one this message is written in when we can tell, else the contact's. */
export function replyLanguage(contact: Pick<OutreachContact, 'language'>, text: string): OutreachLanguage {
  const own = isLang(contact.language) ? contact.language : 'en'
  const seen = detectLang(text, own)
  return isLang(seen) ? seen : own
}

export interface OutreachInbound {
  from: string
  text: string
  providerMessageId: string | null
  hasMedia?: boolean
  /** The tapped reply button's id (b1..b3 on a Buttons node), when the message is a button tap. */
  buttonId?: string | null
  receivedAt?: Date
  /** The number it came in on, when not the contact's usual one: 'team' (the Team WhatsApp inbox marks its own reads). */
  audience?: 'team'
  /** The files on the message, as the provider gave them (id or link): kept under the contact before anything sees them. */
  media?: InboundMediaRef[]
  location?: ReplyLocation | null
  contacts?: ReplyContactCard[]
}

export type InboundResult =
  | { action: 'duplicate' }
  | { action: 'opted_out'; confirmed: boolean }
  /** A workflow was waiting for this reply and took it; the legacy agent turn is skipped. */
  | { action: 'workflow'; resumed: number }
  | { action: 'replied' | 'no_reply' | 'fallback' | 'paused' | 'budget'; reply?: string; tools: string[] }

/**
 * The webhook's hook. True when the sender is an active outreach contact: the message is handled here (even when
 * that fails) and must not reach the shopper bot. False sends it on to the usual routing.
 */
export async function routeOutreachWhatsApp(m: OutreachInbound): Promise<boolean> {
  let contact: OutreachContact | null
  try {
    contact = await findActiveByPhone(m.from)
  } catch (e) {
    console.error('[outreach] contact lookup failed', e instanceof Error ? e.message : e)
    return false
  }
  // A workflow may be waiting on a reply from a number the router would not otherwise claim.
  const viaWorkflow = !contact
  if (!contact) contact = await waitingWorkflowContact(m.from)
  if (!contact) {
    // The team number's own inbox knows its messages, and records and answers a STOP.
    if (m.audience === 'team') return false
    if (await storedBefore(m)) return true
    if (isOptOut(m.text)) await stopMessagedLead(m)
    return false
  }
  try {
    await handleOutreachInbound(contact, m, { workflowOnly: viaWorkflow, number: m.audience === 'team' ? 'team' : 'customer' })
  } catch (e) {
    console.error('[outreach] inbound failed', e instanceof Error ? e.message : e)
    await recordEvent(contact.id, 'whatsapp_inbound_failed', { actor: ACTOR, data: { error: e instanceof Error ? e.message : String(e) } }).catch(() => {})
  }
  return true
}

/** The provider sent a message again that was handled here, though no run waits for this number any more. False when that cannot be looked up. */
async function storedBefore(m: OutreachInbound): Promise<boolean> {
  const e164 = normalizePhone(m.from)
  if (!e164 || !m.providerMessageId) return false
  try {
    const r = await outreachPool().query(
      `SELECT 1 FROM outreach_messages w JOIN outreach_contacts c ON c.id = w.contact_id
        WHERE w.provider_message_id = $1 AND w.direction = 'in' AND c.phone = $2 LIMIT 1`,
      [m.providerMessageId, e164]
    )
    return r.rows.length > 0
  } catch (e) {
    console.error('[outreach] repeated message not looked up', e instanceof Error ? e.message : e)
    return false
  }
}

/**
 * STOP from a lead we wrote to while no run waits for a reply (its site is being made, or the run is over): outreach stops
 * too. The message still goes on to the usual routing, which confirms it. Never throws.
 */
async function stopMessagedLead(m: OutreachInbound): Promise<void> {
  try {
    const e164 = normalizePhone(m.from)
    if (!e164) return
    const r = await outreachPool().query(
      `SELECT c.* FROM outreach_contacts c WHERE c.phone = $1 AND c.kind IS DISTINCT FROM 'shopper' AND c.kind IS DISTINCT FROM 'owner'
          AND EXISTS (SELECT 1 FROM outreach_messages w WHERE w.contact_id = c.id AND w.direction = 'out')`,
      [e164]
    )
    for (const c of r.rows as OutreachContact[]) await optOut(c, replyLanguage(c, m.text), { via: 'keyword', text: m.text, quiet: true })
  } catch (e) {
    console.error('[outreach] opt-out not recorded', e instanceof Error ? e.message : e)
  }
}

/**
 * A store owner's reply on the platform's ecom number. True when the outreach side took it: the owner has a workflow
 * waiting for a reply, or a live agent job. The webhook then still hands the message to the owner support inbox, so
 * staff see every owner message; an owner with nothing waiting goes to the inbox alone, as before. Never throws.
 */
export async function routeOwnerOutreachReply(m: OutreachInbound): Promise<boolean> {
  let contact: OutreachContact | null = null
  let hasJob = false
  try {
    const e164 = normalizePhone(m.from)
    if (!e164) return false
    const r = await outreachPool().query(
      `SELECT c.*,
              EXISTS (SELECT 1 FROM workflow_runs w WHERE w.subject_type = 'contact' AND w.subject_id = c.id::text AND w.status = 'waiting'
                        AND (w.wait->>'event' = 'whatsapp.reply' OR w.wait->'events' @> '"whatsapp.reply"'::jsonb)) AS has_waiting_run,
              EXISTS (SELECT 1 FROM outreach_jobs j WHERE j.contact_id = c.id AND j.status IN ('active', 'waiting')) AS has_job
         FROM outreach_contacts c WHERE c.program = $1 AND c.kind = 'owner' AND c.phone = $2 LIMIT 1`,
      [PROGRAM_OF.owner, e164]
    )
    const row = r.rows[0]
    if (!row || !(row.has_waiting_run || row.has_job)) return false
    const { has_waiting_run: _w, has_job, ...rest } = row
    contact = rest as OutreachContact
    hasJob = !!has_job
  } catch (e) {
    console.error('[outreach] owner lookup failed', e instanceof Error ? e.message : e)
    return false
  }
  try {
    await handleOutreachInbound(contact, m, { workflowOnly: !hasJob, number: 'ecom' })
  } catch (e) {
    console.error('[outreach] owner inbound failed', e instanceof Error ? e.message : e)
    await recordEvent(contact.id, 'whatsapp_inbound_failed', { actor: ACTOR, data: { error: e instanceof Error ? e.message : String(e) } }).catch(() => {})
  }
  return true
}

/** Workflow hooks load the engine on use (it pulls in the nodes) and never let an error reach the message path. */
const workflowEngine = () => import('./workflows/engine')
async function waitingWorkflowContact(phone: string): Promise<OutreachContact | null> {
  try {
    return await (await workflowEngine()).findWaitingContactByPhone(phone)
  } catch {
    return null
  }
}
type Carried = ReturnType<typeof replyMediaFields> & { hasMedia: boolean }

async function resumeWorkflows(contact: OutreachContact, m: OutreachInbound, messageId: string, carried: Carried): Promise<number> {
  try {
    const r = await (await workflowEngine()).emitWorkflowEvent({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: contact.id, data: { text: m.text, messageId, ...carried, buttonId: m.buttonId ?? null, ...replyKeys(m.text, m.buttonId) }, ...(messageId ? { dedupeKey: `wa:${messageId}` } : {}) })
    return r.resumed
  } catch {
    return 0
  }
}

/** trigger.message workflows the reply starts; called only when no waiting run took it. */
async function startMessageWorkflows(contact: OutreachContact, m: OutreachInbound, messageId: string, carried: Carried): Promise<number> {
  try {
    return await (await import('./workflows/nodes/triggers')).startMessageTriggeredRuns(contact, { text: m.text, messageId: messageId || null, buttonId: m.buttonId, ...carried })
  } catch {
    return 0
  }
}

/** Keeps the message's files under the contact; a store that cannot load marks them not kept. */
const keeper = (contact: OutreachContact, m: OutreachInbound, number: WaNumber) => {
  const refs = m.media ?? []
  if (!refs.length) return undefined
  return async () => {
    try {
      return await (await import('./reply-files')).keepReplyMedia(contact, refs, { number, providerMessageId: m.providerMessageId })
    } catch (e) {
      console.error('[outreach] reply media: keeping failed', e instanceof Error ? e.message : e)
      return refs.map(r => notKept(r, 'storage unavailable'))
    }
  }
}

export async function handleOutreachInbound(contact: OutreachContact, m: OutreachInbound, opts: { workflowOnly?: boolean; number?: WaNumber } = {}): Promise<InboundResult> {
  const number = opts.number ?? (m.audience === 'team' ? 'team' : waAudience(contact))
  const hasMedia = !!m.hasMedia || !!m.media?.length
  const lang = replyLanguage(contact, m.text)
  const stop = isOptOut(m.text)
  let stopped: Promise<boolean> | undefined
  const stopNow = () => (stopped ??= optOut(contact, lang, { via: 'keyword', text: m.text }))
  const keepFiles = keeper(contact, m, number)
  // STOP written under a photo does not wait for the photo.
  const keep = keepFiles && (async () => {
    if (stop) await stopNow()
    return keepFiles()
  })
  const stored = await recordInbound(contact, { text: m.text, providerMessageId: m.providerMessageId, receivedAt: m.receivedAt, hasMedia, keep, location: m.location, contacts: m.contacts })
  if (!stored) return { action: 'duplicate' }
  const carried: Carried = { ...replyMediaFields(stored.media, { location: m.location, contacts: m.contacts }), hasMedia }
  if (m.providerMessageId && !captureMode() && m.audience !== 'team') void markWhatsAppRead(m.providerMessageId, waAudience(contact))
  try {
    if (stop) return { action: 'opted_out', confirmed: await stopNow() }
    await waitForEarlier(stored.behind)
    const resumed = await resumeWorkflows(contact, m, stored.messageId, carried)
    if (resumed > 0) return { action: 'workflow', resumed }
    if ((await startMessageWorkflows(contact, m, stored.messageId, carried)) > 0) return { action: 'workflow', resumed: 0 }
  } finally {
    if (stored.receiving) await handedOver(stored.messageId)
  }
  // Reached only because a workflow waited for it, and it no longer does: nothing for the legacy agent.
  if (opts.workflowOnly) return { action: 'no_reply', tools: [] }
  // A team member has the lead (Team WhatsApp): the AI does not answer.
  if (await teamHasLead(contact)) return { action: 'paused', tools: [] }
  const r = await runAgentTurn({ contact, channel: 'whatsapp', trigger: { kind: 'inbound', messageId: stored.messageId }, language: lang })
  if (r.action === 'opted_out') return { action: 'opted_out', confirmed: r.confirmed ?? false }
  return { action: r.action, ...(r.reply ? { reply: r.reply } : {}), tools: r.tools }
}

async function teamHasLead(contact: OutreachContact): Promise<boolean> {
  if (!isLead(contact)) return false
  try {
    return await (await import('@controller/lib/team-whatsapp/timeline')).takenOver(contact.phone)
  } catch {
    return false
  }
}

/** Status opted_out, the number on the suppression list, and one confirmation (`quiet`: someone else sends it). False when it was already done. */
export async function optOut(contact: Pick<OutreachContact, 'id' | 'phone'>, lang: OutreachLanguage, why: { via: 'keyword' | 'assistant'; text?: string; quiet?: boolean }): Promise<boolean> {
  try {
    await transition(contact, 'opted_out', { actor: ACTOR, data: { channel: 'whatsapp', via: why.via, text: why.text?.slice(0, 200) }, set: { opted_out_at: new Date() } })
  } catch (e) {
    if (e instanceof InvalidTransitionError) return false
    throw e
  }
  await outreachPool().query(
    `INSERT INTO outreach_suppressions (phone, reason, source) VALUES ($1, 'whatsapp_stop', 'whatsapp') ON CONFLICT (phone) DO NOTHING`,
    [contact.phone]
  )
  await recordEvent(contact.id, 'suppression_added', { actor: ACTOR, data: { phone: contact.phone, reason: 'whatsapp_stop', source: 'whatsapp' } })
  // A question waiting for their answer ends on its "stopped" exit now, not at its deadline.
  await workflowEngine().then(e => e.emitWorkflowEvent({ kind: 'contact.stopped', subjectType: 'contact', subjectId: contact.id, data: { reason: 'opted_out' } })).catch(() => {})
  if (why.quiet) return true
  const sent = await sendOutreachText(contact.id, OPT_OUT_CONFIRMATION[lang], { actor: ACTOR, optOutConfirmation: true })
  return sent.ok
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 1000) : undefined)

/** The tool's snake_case arguments as an OutreachBrief, dropping empty values. */
export function briefFromArgs(a: Record<string, unknown>): OutreachBrief {
  const b: OutreachBrief = {}
  const set = <K extends keyof OutreachBrief>(k: K, v: OutreachBrief[K] | undefined) => {
    if (v !== undefined) b[k] = v
  }
  set('whatTheyDo', str(a.what_they_do))
  set('audience', str(a.audience))
  const hl = Array.isArray(a.highlights) ? a.highlights.map(str).filter((x): x is string => !!x).slice(0, 10) : []
  if (hl.length) b.highlights = hl
  if (a.contact && typeof a.contact === 'object') {
    const c = a.contact as Record<string, unknown>
    const contact = { phone: str(c.phone), email: str(c.email), whatsapp: str(c.whatsapp) }
    const kept = Object.fromEntries(Object.entries(contact).filter(([, v]) => v)) as OutreachBrief['contact']
    if (kept && Object.keys(kept).length) b.contact = kept
  }
  set('hours', str(a.hours))
  set('address', str(a.address))
  set('style', str(a.style))
  if (isLang(a.language)) b.language = a.language
  return b
}
