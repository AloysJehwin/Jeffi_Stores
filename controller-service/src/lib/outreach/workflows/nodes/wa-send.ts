import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import { isSuppressed } from '../../suppress'
import type { OutreachContact } from '../../types'

// Free-form WhatsApp the workflow nodes send (media, reply buttons): same gates as outreach/whatsapp.ts sendOutreachText
// (opt-out, suppression, recorded consent, the 24-hour window), recorded in outreach_messages and outreach_events, and
// captured instead of sent in test mode. The send helpers in whatsapp.ts have no media or button variants, so they are here.
// A lead's sends land on their Team WhatsApp timeline and go from the Team WhatsApp number once one is active.

export type WaSend = { ok: true; mode: 'sent' | 'captured'; messageId: string; via?: string } | { ok: false; error: string }

export type Sender = 'ecom' | 'customer'

const team = () => import('@controller/lib/team-whatsapp/timeline')
const isLead = (c: Pick<OutreachContact, 'kind'>) => c.kind !== 'owner' && c.kind !== 'shopper'

/** A node's "Send from" wins; a store owner gets the platform's ecom number, a lead the Team WhatsApp number once active, else the customer number. */
async function audienceOf(c: Pick<OutreachContact, 'kind'>, sender?: Sender): Promise<Sender | 'team'> {
  if (sender) return sender
  if (c.kind === 'owner') return 'ecom'
  if (!isLead(c)) return 'customer'
  try {
    return await (await team()).leadAudience()
  } catch {
    return 'customer'
  }
}

async function refusal(c: OutreachContact, now: Date, actor: string): Promise<string | null> {
  if (c.opted_out_at || c.status === 'opted_out') return 'opted_out'
  if (c.status === 'suppressed' || (await isSuppressed(c.phone))) return 'suppressed'
  if (!c.consent_whatsapp_at) return 'no_consent'
  if (!(await import('../../whatsapp')).windowOpen(c, now)) return 'window_closed'
  // The engine holds a workflow's WhatsApp step first; this catches a send from anywhere else.
  if (isLead(c)) {
    const t = await team().catch(() => null)
    if (t && !t.isTeamActor(actor) && (await t.takenOver(c.phone))) return 'taken_over'
  }
  return null
}

async function saveOut(contactId: string, body: string, providerId: string | null, status: string): Promise<string> {
  const r = await outreachPool().query(`INSERT INTO outreach_messages (contact_id, direction, template_slug, body, provider_message_id, status) VALUES ($1,'out',NULL,$2,$3,$4) RETURNING id`, [contactId, body, providerId, status])
  return r.rows[0].id
}

type Media = { kind: WaMediaKind; mime: string; name: string | null; size: null; ref: string }

/** On the lead's timeline; the media's link is its ref (url:…), fetched when a member opens it. Never fails the send. */
async function mirror(c: OutreachContact, m: Parameters<Awaited<ReturnType<typeof team>>['mirrorOutreachSend']>[1]): Promise<void> {
  if (!isLead(c)) return
  try {
    await (await team()).mirrorOutreachSend(c, m)
  } catch (e) {
    console.error('[wa-send] timeline mirror failed', (e as Error)?.message)
  }
}

async function record(c: OutreachContact, actor: string, data: Record<string, unknown>, body: string, sid: string | null, mode: 'sent' | 'captured', media?: Media): Promise<WaSend> {
  let messageId = ''
  try {
    const status = mode === 'captured' ? 'captured' : sid ? 'sent' : 'failed'
    messageId = await saveOut(c.id, body, sid, status)
    await mirror(c, { outreachMessageId: messageId, body, providerMessageId: sid, status, actor, media, meta: data.kind === 'buttons' ? { buttons: data.buttons } : null })
    await recordEvent(c.id, 'whatsapp_out', { actor, data: { ...data, to: c.phone, body, message_id: messageId, mode, status: mode === 'captured' ? 'captured' : sid ? 'sent' : 'failed' } })
  } catch (e) {
    // The message is already out: a failed log write must not fail the step, or a retry would send it again.
    console.error('[wa-send] could not record the message', (e as Error)?.message)
  }
  return sid || mode === 'captured' ? { ok: true, mode, messageId: messageId || sid || '' } : { ok: false, error: 'send_failed' }
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  mp4: 'video/mp4', '3gp': 'video/3gpp', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', amr: 'audio/amr',
}
export type WaMediaKind = 'image' | 'document' | 'video' | 'audio'
const FALLBACK_MIME: Record<WaMediaKind, string> = { image: 'image/jpeg', document: 'application/pdf', video: 'video/mp4', audio: 'audio/mpeg' }
export const mimeFor = (kind: WaMediaKind, url: string, filename?: string): string => {
  const ext = (filename || url.split(/[?#]/)[0]).split('.').pop()?.toLowerCase() ?? ''
  return MIME[ext] ?? FALLBACK_MIME[kind]
}

export async function sendWaMedia(c: OutreachContact, m: { kind: WaMediaKind; url: string; caption?: string; filename?: string }, actor: string, now: Date, sender?: Sender): Promise<WaSend> {
  const why = await refusal(c, now, actor)
  if (why) return { ok: false, error: why }
  const body = m.caption || `[${m.filename || m.kind}]`
  const base = { kind: m.kind, url: m.url }
  const mime = mimeFor(m.kind, m.url, m.filename)
  const media: Media = { kind: m.kind, mime, name: m.filename || null, size: null, ref: `url:${m.url}` }
  if ((await import('../../whatsapp')).captureMode()) return record(c, actor, base, body, null, 'captured', media)
  const { sendWhatsAppDirect } = await import('@/lib/shared/whatsapp')
  const sid = await sendWhatsAppDirect({ phone: c.phone, media: { kind: m.kind, mime, url: m.url, ...(m.caption ? { caption: m.caption } : {}), ...(m.filename ? { filename: m.filename } : {}) }, kind: 'outreach', audience: await audienceOf(c, sender) })
  return record(c, actor, base, body, sid, 'sent', media)
}

/** The body with its options as numbered lines: the fallback where the number has no interactive messages. */
export const numbered = (body: string, buttons: string[]): string => `${body}\n\n${buttons.map((b, i) => `${i + 1}. ${b}`).join('\n')}\n\nReply with a number or the option.`

/**
 * Up to three reply buttons (ids b1..b3, which the inbound handler hands back). Only a Meta Cloud number can show
 * buttons; any other provider gets the same question as numbered lines, and the tap handler accepts the number or the label.
 */
export async function sendWaButtons(c: OutreachContact, body: string, buttons: string[], actor: string, now: Date, sender?: Sender): Promise<WaSend> {
  const why = await refusal(c, now, actor)
  if (why) return { ok: false, error: why }
  const base = { kind: 'buttons', buttons }
  const shown = `${body}\n${buttons.map(b => `▫ ${b}`).join('\n')}`
  if ((await import('../../whatsapp')).captureMode()) return record(c, actor, base, shown, null, 'captured')
  const [{ getFeatureFlags }, { messagingGateAllows, debitMessageEstimate }, { billingTenantId }, { getTenantSender, PLATFORM_TENANT_ID }] = await Promise.all([
    import('@/lib/catalog/site-controls'),
    import('@/lib/shared/messaging/billing'),
    import('@/lib/tenancy/tenant-context'),
    import('@/lib/messaging/tenant-senders'),
  ])
  if (!(await getFeatureFlags().then(f => f.whatsappEnabled, () => process.env.WHATSAPP_DISABLED !== 'true'))) return { ok: false, error: 'whatsapp_off' }
  if (!(await messagingGateAllows('whatsapp', false))) return { ok: false, error: 'wallet_blocked' }
  const tid = await billingTenantId()
  const audience = await audienceOf(c, sender)
  // The platform's ecom number has no interactive path here: numbered text. The Team WhatsApp number is the platform's.
  const ecom = audience === 'ecom'
  const own = ecom ? null : audience === 'team' ? await getTenantSender(PLATFORM_TENANT_ID, 'whatsapp', 'team') : await getTenantSender(tid, 'whatsapp', 'customer')
  const meta = ecom ? null : own ? (own.provider === 'meta' ? { token: own.config.access_token, phoneId: own.config.phone_number_id } : null) : audience !== 'team' && tid === PLATFORM_TENANT_ID ? { token: process.env.META_WHATSAPP_TOKEN, phoneId: process.env.META_WHATSAPP_PHONE_NUMBER_ID } : null
  if (!meta?.token || !meta.phoneId) {
    const { sendWhatsAppDirect } = await import('@/lib/shared/whatsapp')
    const sid = await sendWhatsAppDirect({ phone: c.phone, text: numbered(body, buttons), kind: 'outreach', audience })
    return { ...(await record(c, actor, { ...base, fallback: 'numbered' }, numbered(body, buttons), sid, 'sent')), via: 'text' } as WaSend
  }
  let sid: string
  try {
    const [{ cloudInteractive }, { sendCloudMessage }] = await Promise.all([import('@/lib/whatsapp/interactive'), import('@/lib/messaging/meta-graph')])
    sid = await sendCloudMessage(meta.phoneId, meta.token, cloudInteractive(c.phone, { type: 'button', body, buttons }))
  } catch {
    return { ok: false, error: 'send_failed' }
  }
  // Sent: billing or the record failing must not read as a failed send (a retry would send it twice).
  await Promise.resolve(debitMessageEstimate({ channel: 'whatsapp', providerSid: sid, provider: 'meta' })).catch(() => {})
  return { ...(await record(c, actor, base, shown, sid, 'sent')), via: 'meta' } as WaSend
}
