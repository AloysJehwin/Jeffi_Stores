import { AsyncLocalStorage } from 'node:async_hooks'
import { createFormatters, resolveRecipientLocale, type Formatters, type Translate } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { sendByTemplate } from '@/lib/shared/send-by-template'
import { sendSupportReplyWhatsApp, sendWhatsAppDirect } from '@/lib/shared/whatsapp'
import { outreachPool } from './db'
import { recordEvent } from './events'
import { noteRefusal } from './send-refusal'
import { getContact } from './contacts'
import { handedOver, storeInbound } from './inbound-order'
import { isSuppressed } from './suppress'
import { localValues } from './template-values'
import { mediaLines, type ReplyContactCard, type ReplyLocation, type ReplyMedia } from './reply-media'
import type { OutreachContact } from './types'

// WhatsApp to outreach contacts, from the flagship's customer number (sent as the platform). Templates go through
// messaging-service (outreach/* in its seed catalog), in the contact's language; free text only inside the 24h window that
// an inbound message opens. Templates must be Meta utility ones (requireUtility): workflows never send marketing.
// Nothing goes out without recorded WhatsApp consent. Every send, refusal and inbound is
// kept in outreach_messages + outreach_events. In test mode the message is captured there instead of sent.
// A lead's WhatsApp also lands on their Team WhatsApp timeline (lib/team-whatsapp/timeline), goes from the Team WhatsApp
// number once one is active, and is refused (taken_over) while a team member has taken the lead over.

export const WA_WINDOW_HOURS = 24

/** Which of the platform's numbers sends to a contact: a store owner gets the `ecom` number (where owner support lives), everyone else the customer number. */
export const waAudience = (c: Pick<OutreachContact, 'kind'>): 'ecom' | 'customer' => (c.kind === 'owner' ? 'ecom' : 'customer')

export type WaSender = 'ecom' | 'customer'

// A workflow node's "Send from" choice reaches the send helpers (which the agent tools call) through this store.
const senders = new AsyncLocalStorage<WaSender | undefined>()
/** Runs `fn` with the sender override; undefined keeps the default rule. */
export const withWaSender = <T>(sender: WaSender | undefined, fn: () => T): T => senders.run(sender, fn)

const team = () => import('@controller/lib/team-whatsapp/timeline')
/** A Showcase lead: not a store owner (owner inbox) or a store's shopper (the store's own numbers). */
export const isLead = (c: Pick<OutreachContact, 'kind'>) => c.kind !== 'owner' && c.kind !== 'shopper'

/** The number: the node's "Send from", else an owner's ecom number, a lead's Team WhatsApp number once active, else the customer number. */
async function senderFor(c: Pick<OutreachContact, 'kind'>, sender?: WaSender): Promise<WaSender | 'team'> {
  const chosen = sender ?? senders.getStore()
  if (chosen) return chosen
  if (!isLead(c)) return waAudience(c)
  try {
    return await (await team()).leadAudience()
  } catch {
    return 'customer'
  }
}

/** A team member has this lead: automated sends wait (workflows hold before sending) or are refused here. Team sends never are. */
async function heldByTeam(c: OutreachContact, actor: string): Promise<boolean> {
  if (!isLead(c)) return false
  try {
    const t = await team()
    return !t.isTeamActor(actor) && (await t.takenOver(c.phone))
  } catch {
    return false
  }
}

type Mirror = Parameters<Awaited<ReturnType<typeof team>>['mirrorOutreachSend']>[1]
/** The send on the lead's timeline; never fails the send. */
export async function mirrorSend(c: OutreachContact, m: Mirror): Promise<void> {
  if (!isLead(c)) return
  try {
    await (await team()).mirrorOutreachSend(c, m)
  } catch (e) {
    console.error('[outreach] timeline mirror failed', (e as Error)?.message)
  }
}

export const OUTREACH_TEMPLATES = ['preview_ready', 'details_needed', 'site_live', 'claim', 'callback', 'trial_ending'] as const
export type OutreachTemplate = (typeof OUTREACH_TEMPLATES)[number]

/** Program test mode: OUTREACH_TEST_MODE on/off wins; unset, everything outside production is captured. */
export function captureMode(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = (env.OUTREACH_TEST_MODE ?? '').trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(v)) return true
  if (['0', 'false', 'no', 'off'].includes(v)) return false
  return env.NODE_ENV !== 'production'
}

export interface TemplateSendInput {
  template: OutreachTemplate
  /** Where the button goes: the preview, live site or claim link. */
  url: string
  /** details_needed: brief keys (whatTheyDo, hours…) or plain phrases. */
  missing?: string[]
  /** callback: when we will call. */
  callbackAt?: Date | string
  /** trial_ending: the day the trial ends. */
  trialEndsAt?: Date | string
  actor?: string
  callId?: string | null
  /** Overrides the number the template goes from (default: the contact's kind decides). */
  sender?: WaSender
  /** The call or chat's language; without one, the contact's saved language. */
  language?: string | null
  /** The workflow run that sent it, for the timeline (else the current run's). */
  runId?: string | null
}

// Brief keys that have a plain-words label; anything else is said as the node or agent wrote it. i18n-keys: messaging.outreach.missing.*
const MISSING_KEYS = ['whatTheyDo', 'audience', 'highlights', 'contact', 'hours', 'address', 'style', 'language']

/** Brief keys (or plain phrases) as one readable list: "a, b and c". */
export function missingText(missing: string[], t: Translate): string {
  const parts = [...new Set(missing.map(m => (MISSING_KEYS.includes(m) ? t(`outreach.missing.${m}`) : m.trim())).filter(Boolean))]
  if (parts.length <= 1) return parts[0] ?? t('outreach.moreDetails')
  return t('outreach.list', { start: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] })
}

/** Template variables in the catalog's order: {{1}} owner, {{2}} business, {{3}} the template's own detail. In the language of `t` and `f`. */
export function templateVariables(contact: Pick<OutreachContact, 'owner_name' | 'business_name'>, input: TemplateSendInput, t: Translate, f: Formatters): Record<string, string> {
  const when = (v: Date | string, opts: Intl.DateTimeFormatOptions) => (typeof v === 'string' ? v : f.date(v, opts))
  const vars: Record<string, string> = {
    '1': contact.owner_name?.trim() || t('fallback.name'),
    '2': contact.business_name.trim(),
  }
  if (input.template === 'details_needed') vars['3'] = missingText(input.missing ?? [], t)
  if (input.template === 'callback') vars['3'] = when(input.callbackAt ?? '', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  if (input.template === 'trial_ending') vars['3'] = when(input.trialEndsAt ?? '', { day: 'numeric', month: 'long' })
  return vars
}

const variablesIn = async (locale: string, contact: Pick<OutreachContact, 'owner_name' | 'business_name'>, input: TemplateSendInput) =>
  templateVariables(contact, input, await getTranslator(locale, 'messaging'), createFormatters(locale))

export type RefusalReason = 'not_found' | 'no_consent' | 'opted_out' | 'suppressed' | 'window_closed' | 'invalid_input' | 'taken_over'
export type SendOutcome =
  | { ok: true; mode: 'sent' | 'captured'; messageId: string; providerMessageId: string | null }
  | { ok: false; reason: RefusalReason | 'failed'; error?: string; messageId?: string }

export const windowOpen = (c: Pick<OutreachContact, 'wa_window_expires_at'>, now: Date = new Date()) =>
  !!c.wa_window_expires_at && new Date(c.wa_window_expires_at).getTime() > now.getTime()

interface Gate {
  text?: boolean
  /** The one reply to a STOP: no consent or opt-out check, still only inside the window. */
  optOutConfirmation?: boolean
}

async function refusal(contact: OutreachContact, g: Gate, now: Date): Promise<RefusalReason | null> {
  if (!g.optOutConfirmation) {
    if (contact.opted_out_at || contact.status === 'opted_out') return 'opted_out'
    if (contact.status === 'suppressed' || (await isSuppressed(contact.phone))) return 'suppressed'
    if (!contact.consent_whatsapp_at) return 'no_consent'
  }
  if (g.text && !windowOpen(contact, now)) return 'window_closed'
  return null
}

async function refuse(contact: OutreachContact | null, contactId: string, reason: RefusalReason, data: Record<string, unknown>, actor: string): Promise<SendOutcome> {
  await recordEvent(contact?.id ?? null, 'whatsapp_refused', { actor, data: { ...data, reason, contact_id: contactId } })
  return { ok: false, reason }
}

async function saveOut(contactId: string, slug: string | null, body: string, providerId: string | null, status: string): Promise<string> {
  const r = await outreachPool().query(
    `INSERT INTO outreach_messages (contact_id, direction, template_slug, body, provider_message_id, status) VALUES ($1,'out',$2,$3,$4,$5) RETURNING id`,
    [contactId, slug, body, providerId, status]
  )
  return r.rows[0].id
}

const CLAIM_MASK = '[claim link]'
const URL_RE = /^https?:\/\/\S+$/i

// A send with no body back: the slug, and why it failed, so the contact's messages say it.
const sentText = (slug: string, error: string | null) => (!error ? `[${slug}]` : error.includes(slug) ? error : `[${slug}] ${error}`)

/** One approved outreach template, in the conversation's or contact's language, with its URL button. */
export async function sendOutreachTemplate(contactId: string, input: TemplateSendInput, now: Date = new Date()): Promise<SendOutcome> {
  const actor = input.actor ?? 'system'
  const contact = await getContact(contactId)
  if (!contact) return refuse(null, contactId, 'not_found', { template: input.template }, actor)
  // The outreach templates are for Showcase leads; an owner's links go out as text (sendOwnerLink).
  if (contact.kind === 'owner' || !OUTREACH_TEMPLATES.includes(input.template) || !URL_RE.test(input.url ?? ''))
    return refuse(contact, contactId, 'invalid_input', { template: input.template }, actor)
  const reason = await refusal(contact, {}, now)
  if (reason) return refuse(contact, contactId, reason, { template: input.template }, actor)
  if (await heldByTeam(contact, actor)) return refuse(contact, contactId, 'taken_over', { template: input.template }, actor)

  const slug = `outreach/${input.template}`
  const locale = resolveRecipientLocale({ preferred: input.language ?? contact.language })
  const english = await variablesIn('en', contact, input)
  const own = locale === 'en' ? english : await variablesIn(locale, contact, input)
  // The claim link is a bearer credential: never stored readable in events (or messages in production).
  const claim = input.template === 'claim'
  const shown = claim ? CLAIM_MASK : input.url
  const base = { template: input.template, slug, to: contact.phone, language: locale, variables: own, button_url: shown, ...(claim ? { claimLinkSent: true } : {}) }

  if (captureMode()) {
    const head = `[${slug}] ${Object.entries(own).map(([k, v]) => `{{${k}}}=${v}`).join(' · ')} → `
    const body = head + shown
    // Outside production the captured message keeps the real link: the E2E harness needs it for the claim step.
    const messageId = await saveOut(contact.id, slug, claim && process.env.NODE_ENV !== 'production' ? head + input.url : body, null, 'captured')
    await mirrorSend(contact, { outreachMessageId: messageId, slug, body, status: 'captured', actor, runId: input.runId })
    await recordEvent(contact.id, 'whatsapp_out', { actor, callId: input.callId, data: { ...base, body, message_id: messageId, mode: 'captured' } })
    return { ok: true, mode: 'captured', messageId, providerMessageId: null }
  }

  // The Hindi `_hi` templates are the hi variants of these slugs; without an approved one the English goes out.
  const res = await sendByTemplate({
    channel: 'whatsapp', slug, to: contact.phone, variables: english, buttonUrl: input.url,
    locale, localize: locale === 'en' ? undefined : () => own,
    asPlatform: true, audience: await senderFor(contact, input.sender), reference: `outreach:${contact.id}`, requireUtility: true,
  })
  const language = res.locale ?? locale
  const sent = { ...base, language, variables: language === 'en' ? english : own }
  const ok = res.status !== 'failed' && res.status !== 'skipped'
  const error = ok ? null : noteRefusal(slug, res.code) ?? res.error ?? res.status
  const text = res.body || sentText(slug, error)
  const body = claim ? text.split(input.url).join(CLAIM_MASK) : text
  const messageId = await saveOut(contact.id, slug, body, res.providerSid ?? null, ok ? res.status || 'sent' : 'failed')
  await mirrorSend(contact, { outreachMessageId: messageId, slug, body, providerMessageId: res.providerSid ?? null, status: ok ? res.status || 'sent' : 'failed', error, actor, runId: input.runId })
  await recordEvent(contact.id, 'whatsapp_out', {
    actor, callId: input.callId,
    data: { ...sent, body, message_id: messageId, mode: 'sent', status: ok ? res.status : 'failed', error },
  })
  return error === null ? { ok: true, mode: 'sent', messageId, providerMessageId: res.providerSid ?? null } : { ok: false, reason: 'failed', error, messageId }
}

export interface LibrarySendInput {
  channel: 'whatsapp' | 'sms'
  /** An approved messaging-library template (messaging-service catalog), e.g. chat/followup. */
  slug: string
  /** The template's values: WhatsApp's {{1}}, {{2}}…, an SMS body's {{names}}; other keys are dropped ({{brand_name}} is messaging-service's). */
  variables?: Record<string, unknown>
  actor?: string
  sender?: WaSender
  /** WhatsApp: where the template's URL button goes. */
  buttonUrl?: string
  /** WhatsApp: the image or document a media header carries. */
  mediaUrl?: string
  runId?: string | null
}

const SLUG_RE = /^[a-z0-9][a-z0-9_/.-]{0,99}$/i
const VAR_RE = /^\d{1,2}$/
const SMS_VAR_RE = /^[A-Za-z0-9_]{1,40}$/

/** Any library template with the caller's values: the outreach gates (SMS skips the WhatsApp consent), capture mode, the audit row. */
export async function sendLibraryTemplate(contactId: string, input: LibrarySendInput, now: Date = new Date()): Promise<SendOutcome> {
  const actor = input.actor ?? 'system'
  const slug = String(input.slug ?? '').trim()
  const sms = input.channel === 'sms'
  const contact = await getContact(contactId)
  const what = { template: slug, channel: input.channel }
  if (!contact) return refuse(null, contactId, 'not_found', what, actor)
  if (!SLUG_RE.test(slug)) return refuse(contact, contactId, 'invalid_input', what, actor)
  const reason = sms
    ? contact.opted_out_at || contact.status === 'opted_out' ? 'opted_out' : contact.status === 'suppressed' || (await isSuppressed(contact.phone)) ? 'suppressed' : null
    : await refusal(contact, {}, now)
  if (reason) return refuse(contact, contactId, reason, what, actor)
  if (!sms && (await heldByTeam(contact, actor))) return refuse(contact, contactId, 'taken_over', what, actor)

  const variables: Record<string, string> = {}
  const keyRe = sms ? SMS_VAR_RE : VAR_RE
  for (const [k, v] of Object.entries(input.variables ?? {})) if (keyRe.test(k) && v != null && String(v).trim()) variables[k] = String(v).trim().slice(0, 500)
  const logSlug = sms ? `sms:${slug}` : slug
  const kind = sms ? 'sms_out' : 'whatsapp_out'
  // A store owner's language is their account's; a lead's is on the contact, else the account saved under the phone (both found by sendByTemplate).
  const locale = contact.kind !== 'owner' && contact.language ? resolveRecipientLocale({ preferred: contact.language }) : undefined
  const base = { ...what, slug, to: contact.phone, variables, library: true, ...(locale ? { language: locale } : {}) }
  if (captureMode()) {
    const body = `[${logSlug}] ${Object.entries(variables).map(([k, v]) => `{{${k}}}=${v}`).join(' · ')}`
    const messageId = await saveOut(contact.id, logSlug, body, null, 'captured')
    if (!sms) await mirrorSend(contact, { outreachMessageId: messageId, slug, body, status: 'captured', actor, runId: input.runId })
    await recordEvent(contact.id, kind, { actor, data: { ...base, body, message_id: messageId, mode: 'captured' } })
    return { ok: true, mode: 'captured', messageId, providerMessageId: null }
  }
  const res = await sendByTemplate({
    channel: input.channel, slug, to: contact.phone, variables, locale, localize: (t, f) => localValues(variables, t, f),
    ...(!sms && input.buttonUrl ? { buttonUrl: input.buttonUrl } : {}),
    ...(!sms && input.mediaUrl ? { mediaUrl: input.mediaUrl } : {}),
    ...(sms ? {} : { requireUtility: true }),
    asPlatform: true, audience: sms ? input.sender ?? senders.getStore() ?? waAudience(contact) : await senderFor(contact, input.sender), reference: `outreach:${contact.id}`,
  })
  const ok = res.status !== 'failed' && res.status !== 'skipped'
  const error = ok ? null : noteRefusal(slug, res.code) ?? res.error ?? res.status
  const body = res.body || sentText(logSlug, error)
  const messageId = await saveOut(contact.id, logSlug, body, res.providerSid ?? null, ok ? res.status || 'sent' : 'failed')
  if (!sms) await mirrorSend(contact, { outreachMessageId: messageId, slug, body, providerMessageId: res.providerSid ?? null, status: ok ? res.status || 'sent' : 'failed', error, actor, runId: input.runId })
  await recordEvent(contact.id, kind, { actor, data: { ...base, ...(res.locale ? { language: res.locale } : {}), body, message_id: messageId, mode: 'sent', status: ok ? res.status : 'failed', error } })
  return error === null ? { ok: true, mode: 'sent', messageId, providerMessageId: res.providerSid ?? null } : { ok: false, reason: 'failed', error, messageId }
}

/** Free text, only inside the 24h window (replies to the owner's messages). */
export async function sendOutreachText(
  contactId: string,
  text: string,
  opts: { actor?: string; optOutConfirmation?: boolean; sender?: WaSender; runId?: string | null } = {},
  now: Date = new Date()
): Promise<SendOutcome> {
  const actor = opts.actor ?? 'system'
  const contact = await getContact(contactId)
  if (!contact) return refuse(null, contactId, 'not_found', { kind: 'text' }, actor)
  const body = text.trim().slice(0, 4000)
  if (!body) return refuse(contact, contactId, 'invalid_input', { kind: 'text' }, actor)
  // An owner outside the 24h window gets the approved support template, the way owner-support replies go out.
  const viaTemplate = contact.kind === 'owner' && !windowOpen(contact, now) && !opts.optOutConfirmation
  const reason = await refusal(contact, { text: !viaTemplate, optOutConfirmation: opts.optOutConfirmation }, now)
  if (reason) return refuse(contact, contactId, reason, { kind: 'text' }, actor)
  if (!opts.optOutConfirmation && (await heldByTeam(contact, actor))) return refuse(contact, contactId, 'taken_over', { kind: 'text' }, actor)
  const mirror = { body, actor, runId: opts.runId, system: !!opts.optOutConfirmation }

  const base = { kind: 'text', to: contact.phone, body, opt_out_confirmation: !!opts.optOutConfirmation, ...(contact.kind === 'owner' ? { audience: 'owner' } : {}) }
  if (captureMode()) {
    const messageId = await saveOut(contact.id, null, body, null, 'captured')
    await mirrorSend(contact, { ...mirror, outreachMessageId: messageId, status: 'captured' })
    await recordEvent(contact.id, 'whatsapp_out', { actor, data: { ...base, message_id: messageId, mode: 'captured' } })
    return { ok: true, mode: 'captured', messageId, providerMessageId: null }
  }
  if (viaTemplate) {
    let code: string | undefined
    const sent = await sendSupportReplyWhatsApp({ phone: contact.phone, message: body.slice(0, 1000), audience: 'ecom', requireUtility: true, onRefused: c => { code = c } })
    const messageId = await saveOut(contact.id, 'support/reply', body, null, sent ? 'sent' : 'failed')
    const error = sent ? null : noteRefusal('support/reply', code) ?? 'send failed'
    await recordEvent(contact.id, 'whatsapp_out', { actor, data: { ...base, message_id: messageId, mode: 'sent', via: 'template', status: sent ? 'sent' : 'failed', ...(error ? { error } : {}) } })
    return error === null ? { ok: true, mode: 'sent', messageId, providerMessageId: null } : { ok: false, reason: 'failed', error, messageId }
  }
  const sid = await sendWhatsAppDirect({ phone: contact.phone, text: body, kind: 'outreach', audience: await senderFor(contact, opts.sender) })
  const messageId = await saveOut(contact.id, null, body, sid, sid ? 'sent' : 'failed')
  await mirrorSend(contact, { ...mirror, outreachMessageId: messageId, providerMessageId: sid, status: sid ? 'sent' : 'failed', error: sid ? null : 'send failed' })
  await recordEvent(contact.id, 'whatsapp_out', { actor, data: { ...base, message_id: messageId, mode: 'sent', status: sid ? 'sent' : 'failed' } })
  return sid ? { ok: true, mode: 'sent', messageId, providerMessageId: sid } : { ok: false, reason: 'failed', error: 'send failed', messageId }
}

export interface InboundRecord {
  text: string
  providerMessageId: string | null
  receivedAt?: Date
  hasMedia?: boolean
  /** Fetches and keeps the message's files; runs once its row is stored. */
  keep?: () => Promise<ReplyMedia[]>
  location?: ReplyLocation | null
  contacts?: ReplyContactCard[]
}

/** Stores an inbound message, before its files are fetched (inbound-order.ts), and opens the 24h window from it. Null when this provider message was already stored. */
export async function recordInbound(
  contact: Pick<OutreachContact, 'id' | 'phone'> & Partial<Pick<OutreachContact, 'kind' | 'owner_name' | 'business_name'>>,
  m: InboundRecord
): Promise<{ messageId: string; windowExpiresAt: Date; media: ReplyMedia[]; receiving: boolean; behind: string[] } | null> {
  const pool = outreachPool()
  const at = m.receivedAt ?? new Date()
  const windowExpiresAt = new Date(at.getTime() + WA_WINDOW_HOURS * 3600_000)
  // The chat the agent reads names each file and where it is kept; a bare [attachment] only when nothing more is known.
  const bodyWith = (media: ReplyMedia[]) => {
    const carried = mediaLines(media, { location: m.location, contacts: m.contacts }, m.text)
    return [m.text.trim(), ...(carried.length ? carried : m.hasMedia || m.keep ? ['[attachment]'] : [])].filter(Boolean).join('\n')
  }
  const row = await storeInbound(contact.id, { body: bodyWith([]), providerMessageId: m.providerMessageId, hasFiles: !!m.keep })
  if (!row) return null
  try {
    // Never moves the window back (a late, out-of-order delivery).
    await pool.query(
      `UPDATE outreach_contacts SET wa_window_expires_at = GREATEST(COALESCE(wa_window_expires_at, $2), $2), updated_at = now() WHERE id = $1`,
      [contact.id, windowExpiresAt]
    )
    const media = m.keep ? await m.keep() : []
    if (m.keep) {
      const r = await pool.query(`UPDATE outreach_messages SET body = $2 WHERE id = $1`, [row.id, bodyWith(media)])
      // The contact was erased meanwhile: what was just kept goes too.
      if (r.rowCount === 0) {
        await (await import('./reply-files')).eraseKeptFiles(contact.id, media.flatMap(f => f.fileId ?? []))
        throw new Error('the contact was erased while its files were fetched')
      }
    }
    // A lead's message on their Team WhatsApp timeline too (the team number's handler may have stored it first: same provider id).
    if (contact.kind && isLead({ kind: contact.kind } as Pick<OutreachContact, 'kind'>)) {
      await team()
        .then(t => t.mirrorOutreachInbound(contact, { outreachMessageId: row.id, text: m.text, providerMessageId: m.providerMessageId, hasMedia: m.hasMedia || media.length > 0, media, at }))
        .catch(e => console.error('[outreach] timeline mirror failed', (e as Error)?.message))
    }
    const files = media.length ? { media: media.map(f => ({ kind: f.kind, mime: f.mime, kept: f.kept, ...(f.fileId ? { file_id: f.fileId } : {}) })) } : {}
    await recordEvent(contact.id, 'whatsapp_in', { actor: `whatsapp:${contact.phone}`, data: { message_id: row.id, provider_message_id: m.providerMessageId, has_media: !!m.hasMedia || media.length > 0, ...files } })
    return { messageId: row.id, windowExpiresAt, media, receiving: row.receiving, behind: row.behind }
  } catch (e) {
    if (row.receiving) await handedOver(row.id)
    throw e
  }
}

export interface CapturedWhatsApp {
  eventId: number
  messageId: string
  contactId: string
  to: string
  kind: 'template' | 'text'
  template: OutreachTemplate | null
  slug: string | null
  language: string | null
  variables: Record<string, string>
  buttonUrl: string | null
  body: string
  at: string
}

/** What test mode captured instead of sending, oldest first (the E2E harness reads this). */
export async function readCapturedWhatsApp(opts: { contactId?: string; phone?: string; since?: Date } = {}): Promise<CapturedWhatsApp[]> {
  const where = [`e.kind = 'whatsapp_out'`, `e.data->>'mode' = 'captured'`]
  const params: unknown[] = []
  const add = (sql: string, v: unknown) => {
    params.push(v)
    where.push(sql.replace('?', `$${params.length}`))
  }
  if (opts.contactId) add('e.contact_id = ?', opts.contactId)
  if (opts.phone) add(`e.data->>'to' = ?`, opts.phone)
  if (opts.since) add('e.created_at >= ?', opts.since)
  const r = await outreachPool().query(`SELECT e.id, e.contact_id, e.data, e.created_at, m.body AS message_body
       FROM outreach_events e LEFT JOIN outreach_messages m ON m.id::text = e.data->>'message_id' WHERE ${where.join(' AND ')} ORDER BY e.id`, params)
  return r.rows.map((row: { id: number | string; contact_id: string; data: Record<string, any>; created_at: string | Date; message_body?: string | null }) => {
    const d = row.data ?? {}
    // Claim links are masked in the event; the captured message holds the real one outside production.
    const masked = d.button_url === CLAIM_MASK
    const real = masked ? row.message_body?.split('→ ').pop()?.trim() : undefined
    const link = real && URL_RE.test(real) ? real : null
    return {
      eventId: Number(row.id),
      messageId: d.message_id,
      contactId: row.contact_id,
      to: d.to,
      kind: d.kind === 'text' ? 'text' : 'template',
      template: d.template ?? null,
      slug: d.slug ?? null,
      language: d.language ?? null,
      variables: d.variables ?? {},
      buttonUrl: masked ? link : d.button_url ?? null,
      body: masked && link ? row.message_body! : d.body ?? '',
      at: new Date(row.created_at).toISOString(),
    }
  })
}
