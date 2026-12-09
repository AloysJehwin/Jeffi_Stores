import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import { isSuppressed } from '../../suppress'
import type { OutreachContact } from '../../types'

// Free-form WhatsApp the workflow nodes send (media, reply buttons): same gates as outreach/whatsapp.ts sendOutreachText
// (opt-out, suppression, recorded consent, the 24-hour window), recorded in outreach_messages and outreach_events, and
// captured instead of sent in test mode. The send helpers in whatsapp.ts have no media or button variants, so they are here.

export type WaSend = { ok: true; mode: 'sent' | 'captured'; messageId: string; via?: string } | { ok: false; error: string }

export type Sender = 'ecom' | 'customer'

/** A store owner is reached on the platform's ecom number (the same rule as whatsapp.ts waAudience); a node's "Send from" overrides it. */
const audienceOf = (c: Pick<OutreachContact, 'kind'>, sender?: Sender): Sender => sender ?? (c.kind === 'owner' ? 'ecom' : 'customer')

async function refusal(c: OutreachContact, now: Date): Promise<string | null> {
  if (c.opted_out_at || c.status === 'opted_out') return 'opted_out'
  if (c.status === 'suppressed' || (await isSuppressed(c.phone))) return 'suppressed'
  if (!c.consent_whatsapp_at) return 'no_consent'
  if (!(await import('../../whatsapp')).windowOpen(c, now)) return 'window_closed'
  return null
}

async function saveOut(contactId: string, body: string, providerId: string | null, status: string): Promise<string> {
  const r = await outreachPool().query(`INSERT INTO outreach_messages (contact_id, direction, template_slug, body, provider_message_id, status) VALUES ($1,'out',NULL,$2,$3,$4) RETURNING id`, [contactId, body, providerId, status])
  return r.rows[0].id
}

async function record(c: OutreachContact, actor: string, data: Record<string, unknown>, body: string, sid: string | null, mode: 'sent' | 'captured'): Promise<WaSend> {
  let messageId = ''
  try {
    messageId = await saveOut(c.id, body, sid, mode === 'captured' ? 'captured' : sid ? 'sent' : 'failed')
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
  const why = await refusal(c, now)
  if (why) return { ok: false, error: why }
  const body = m.caption || `[${m.filename || m.kind}]`
  const base = { kind: m.kind, url: m.url }
  if ((await import('../../whatsapp')).captureMode()) return record(c, actor, base, body, null, 'captured')
  const { sendWhatsAppDirect } = await import('@/lib/shared/whatsapp')
  const sid = await sendWhatsAppDirect({ phone: c.phone, media: { kind: m.kind, mime: mimeFor(m.kind, m.url, m.filename), url: m.url, ...(m.caption ? { caption: m.caption } : {}), ...(m.filename ? { filename: m.filename } : {}) }, kind: 'outreach', audience: audienceOf(c, sender) })
  return record(c, actor, base, body, sid, 'sent')
}

/** The body with its options as numbered lines: the fallback where the number has no interactive messages. */
export const numbered = (body: string, buttons: string[]): string => `${body}\n\n${buttons.map((b, i) => `${i + 1}. ${b}`).join('\n')}\n\nReply with a number or the option.`

/**
 * Up to three reply buttons (ids b1..b3, which the inbound handler hands back). Only a Meta Cloud number can show
 * buttons; any other provider gets the same question as numbered lines, and the tap handler accepts the number or the label.
 */
export async function sendWaButtons(c: OutreachContact, body: string, buttons: string[], actor: string, now: Date, sender?: Sender): Promise<WaSend> {
  const why = await refusal(c, now)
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
  // The platform's ecom number has no interactive path here: numbered text.
  const ecom = audienceOf(c, sender) === 'ecom'
  const own = ecom ? null : await getTenantSender(tid, 'whatsapp', 'customer')
  const meta = ecom ? null : own ? (own.provider === 'meta' ? { token: own.config.access_token, phoneId: own.config.phone_number_id } : null) : tid === PLATFORM_TENANT_ID ? { token: process.env.META_WHATSAPP_TOKEN, phoneId: process.env.META_WHATSAPP_PHONE_NUMBER_ID } : null
  if (!meta?.token || !meta.phoneId) {
    const { sendWhatsAppDirect } = await import('@/lib/shared/whatsapp')
    const sid = await sendWhatsAppDirect({ phone: c.phone, text: numbered(body, buttons), kind: 'outreach', audience: audienceOf(c, sender) })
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
