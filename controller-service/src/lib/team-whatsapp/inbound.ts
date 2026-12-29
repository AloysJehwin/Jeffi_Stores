import 'server-only'
import { getTranslator } from '@jeffi/i18n/load'
import { sendWhatsAppDirect } from '@/lib/shared/whatsapp'
import { controlPlanePool } from '@/lib/tenant-registry'
import { isOptOut, replyLanguage, routeOutreachWhatsApp } from '@controller/lib/outreach/inbound'
import { captureMode } from '@controller/lib/outreach/whatsapp'
import { InvalidTransitionError, transition } from '@controller/lib/outreach/state'
import { recordEvent } from '@controller/lib/outreach/events'
import { OPT_OUT_CONFIRMATION } from '@controller/lib/outreach/agent/wa-lines'
import type { OutreachLanguage } from '@controller/lib/outreach/types'
import { mediaRefsFromTeam, type ReplyContactCard, type ReplyLocation } from '@controller/lib/outreach/reply-media'
import { contactByPhone, insertMessage, phoneOf, seenProviderId, settleMessage } from './store'
import { recordTimeline } from './timeline'
import type { TeamWaMedia } from './types'

// A message that arrived on the Team WhatsApp number (every provider's webhook routes audience 'team' here). It lands
// on that phone's timeline: the thread opens, the window opens for 24 hours and unread goes up. Media stays a provider
// ref, downloaded when a member opens it. A known lead's message then takes the outreach path too (a workflow waiting
// for the reply sees it; the AI answers unless the lead is taken over); the outreach copy is deduplicated by provider
// id. STOP opts the person out and confirms from the team number.

export interface TeamInbound {
  provider: string
  providerSid: string | null
  /** As the provider sent it: whatsapp:+91…, +91… or 91…. */
  from: string
  text: string
  profileName?: string | null
  media?: { ref: string; mime?: string | null; filename?: string | null; kind?: string | null }[]
  /** A shared place or contact card, passed on to outreach as data. */
  location?: ReplyLocation | null
  contacts?: ReplyContactCard[]
}

const ACTOR = 'team_whatsapp'
const MEDIA_KINDS = new Set(['image', 'video', 'audio', 'document', 'sticker'])

function mediaKind(m: { mime?: string | null; kind?: string | null }): TeamWaMedia['kind'] {
  if (m.kind && MEDIA_KINDS.has(m.kind)) return m.kind as TeamWaMedia['kind']
  const mime = m.mime ?? ''
  if (mime === 'image/webp') return 'sticker'
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  return 'document'
}

export async function handleTeamWhatsApp(m: TeamInbound): Promise<{ conversationId: string; optedOut: boolean } | null> {
  const phone = phoneOf(m.from)
  if (!phone) return null
  if (m.providerSid && (await seenProviderId(m.providerSid))) return null
  const contact = await contactByPhone(phone)
  const text = (m.text ?? '').trim()
  const items = m.media ?? []
  const base = {
    phone,
    contactId: contact?.id ?? null,
    contactName: contact?.name ?? (m.profileName?.trim() || null),
    direction: 'in' as const,
    provider: m.provider,
    status: 'received',
    sender: 'customer' as const,
  }
  if (!items.length) {
    await recordTimeline({ ...base, kind: 'text', body: text || null, providerMessageId: m.providerSid })
  } else {
    // One message per file; the text goes with the first. Later files keep the provider id unique with a suffix.
    for (const [i, it] of items.entries()) {
      await recordTimeline({
        ...base,
        kind: 'media',
        body: i === 0 ? text || null : null,
        media: { kind: mediaKind(it), mime: it.mime ?? null, name: it.filename ?? null, size: null, ref: it.ref },
        providerMessageId: m.providerSid ? (i === 0 ? m.providerSid : `${m.providerSid}:${i}`) : null,
      })
    }
  }
  const conv = (await controlPlanePool().query(`SELECT id, contact_id FROM team_wa_conversations WHERE phone = $1`, [phone])).rows[0]
  if (!conv) return null
  // A known lead: outreach records it (its opt-out included) and wakes a waiting workflow; false for anyone else.
  let outreach = false
  try {
    outreach = await routeOutreachWhatsApp({
      from: phone,
      text,
      providerMessageId: m.providerSid,
      hasMedia: items.length > 0,
      audience: 'team',
      media: mediaRefsFromTeam(items),
      location: m.location ?? null,
      contacts: m.contacts ?? [],
    })
  } catch (e) {
    console.error('[team-whatsapp] outreach path failed', (e as Error)?.message)
  }
  const stop = !!text && isOptOut(text)
  if (stop && outreach) await noteOptOut(conv.id)
  const optedOut = stop ? (outreach ? true : await teamOptOut(conv, phone, text)) : false
  return { conversationId: conv.id, optedOut }
}

async function noteOptOut(conversationId: string): Promise<void> {
  const t = await getTranslator('en', 'controller.api')
  await insertMessage({ conversationId, direction: 'out', kind: 'system', body: t('teamWaSystemOptedOut') })
}

/** STOP on the team number: the contact opts out, the phone is suppressed, and one confirmation goes back. */
async function teamOptOut(conv: Record<string, any>, phone: string, text: string): Promise<boolean> {
  const pool = controlPlanePool()
  const contact = conv.contact_id ? ((await pool.query(`SELECT id, phone, language FROM outreach_contacts WHERE id = $1`, [conv.contact_id])).rows[0] ?? null) : null
  if (contact) {
    try {
      await transition(contact, 'opted_out', { actor: ACTOR, data: { channel: 'whatsapp', number: 'team', via: 'keyword', text: text.slice(0, 200) }, set: { opted_out_at: new Date() } })
    } catch (e) {
      if (!(e instanceof InvalidTransitionError)) throw e
    }
  }
  await pool.query(`INSERT INTO outreach_suppressions (phone, reason, source) VALUES ($1, 'whatsapp_stop', 'team_whatsapp') ON CONFLICT (phone) DO NOTHING`, [phone])
  if (contact) await recordEvent(contact.id, 'suppression_added', { actor: ACTOR, data: { phone, reason: 'whatsapp_stop', source: 'team_whatsapp' } })

  await noteOptOut(conv.id)

  const lang: OutreachLanguage = replyLanguage({ language: contact?.language ?? 'en' }, text)
  const body = OPT_OUT_CONFIRMATION[lang] ?? OPT_OUT_CONFIRMATION.en
  const queued = await insertMessage({ conversationId: conv.id, direction: 'out', kind: 'text', body, status: 'queued', authorName: 'Jeffi Stores', sender: 'system' })
  if (!queued) return true
  if (captureMode()) {
    await settleMessage(queued.id, { status: 'captured', provider: 'capture' })
    return true
  }
  try {
    const sid = await sendWhatsAppDirect({ phone, text: body, kind: 'team_whatsapp_opt_out', audience: 'team' })
    await settleMessage(queued.id, sid ? { status: 'sent', providerMessageId: sid } : { status: 'failed', error: 'send_failed' })
  } catch (e) {
    await settleMessage(queued.id, { status: 'failed', error: ((e as Error)?.message || 'send_failed').slice(0, 300) })
  }
  return true
}
