import 'server-only'
import { sendWhatsAppDirect, sendSupportReplyWhatsApp } from '@/lib/shared/whatsapp'
import { sendAuditedMail, mailShell, escapeHtml } from '@/lib/email/shared'
import { mailFor } from '@/lib/email/recipient'
import { ownerHelpAddress } from './address'
import type { SupportChannel } from './types'

// One team reply out over the channel it was written for, through the shared messaging helpers (messaging-service when
// MESSAGING_INLINE=false), from the flagship's ecom number for WhatsApp. They apply the Site Controls switches and the
// wallet gate and return nothing when they refuse, which shows here as a failed send.

export interface DeliveryTarget {
  id: string
  channel: SupportChannel
  contactPhone: string | null
  contactEmail: string | null
  ownerEmail: string | null
  subject: string | null
  /** A mail that starts a conversation: the subject as written, no "Re:". */
  fresh?: boolean
  replyToken: string
  waWindowExpiresAt: string | null
  lastEmailMessageId: string | null
}

export interface DeliveryResult {
  ok: boolean
  error: string | null
  provider: string | null
  providerMessageId: string | null
}

const fail = (error: string): DeliveryResult => ({ ok: false, error, provider: null, providerMessageId: null })

export async function deliverReply(c: DeliveryTarget, body: string, authorName: string): Promise<DeliveryResult> {
  try {
    if (c.channel === 'chat') return { ok: true, error: null, provider: 'chat', providerMessageId: null }
    if (c.channel === 'whatsapp') return await viaWhatsApp(c, body)
    return await viaEmail(c, body, authorName)
  } catch (err) {
    return fail(err instanceof Error ? err.message.slice(0, 200) : 'Send failed')
  }
}

async function viaWhatsApp(c: DeliveryTarget, body: string): Promise<DeliveryResult> {
  if (!c.contactPhone) return fail('No WhatsApp number for this owner')
  const inWindow = !!c.waWindowExpiresAt && new Date(c.waWindowExpiresAt).getTime() > Date.now()
  if (inWindow) {
    const sid = await sendWhatsAppDirect({ phone: c.contactPhone, text: body, kind: 'owner_support_reply', audience: 'ecom' })
    return sid ? { ok: true, error: null, provider: 'whatsapp', providerMessageId: sid } : fail('WhatsApp did not send it (switched off in Site Controls, wallet gate or provider error)')
  }
  // Outside the 24h window only the approved support template may go out.
  const ok = await sendSupportReplyWhatsApp({ phone: c.contactPhone, message: body.slice(0, 1000), audience: 'ecom' })
  return ok ? { ok: true, error: null, provider: 'whatsapp-template', providerMessageId: null } : fail('The WhatsApp support template did not send (switched off in Site Controls or provider error)')
}

async function viaEmail(c: DeliveryTarget, body: string, authorName: string): Promise<DeliveryResult> {
  const to = c.contactEmail || c.ownerEmail
  if (!to) return fail('No email address for this owner')
  const replyTo = ownerHelpAddress(c.replyToken)
  // The team's words go out as written; only the frame around them is translated.
  const m = await mailFor('email.owner.support', { kind: 'owner', email: c.ownerEmail || to })
  const subject = c.subject ? (c.fresh || /^re:/i.test(c.subject) ? c.subject : `Re: ${c.subject}`) : m.t('subject')
  const html = mailShell({
    brand: 'Jeffi Stores',
    ...m.frame,
    kicker: m.t('kicker'),
    title: m.t('title', { author: authorName }),
    content: `<p style="white-space:pre-wrap;">${escapeHtml(body)}</p><p class="muted">${m.t('continue')}</p>`,
  })
  const r = await sendAuditedMail({
    to,
    subject,
    html,
    text: body,
    kind: 'owner_support_reply',
    locale: m.locale,
    entityType: 'owner_support_conversations',
    entityId: c.id,
    replyTo,
    inReplyTo: c.lastEmailMessageId ? `<${c.lastEmailMessageId}>` : undefined,
  })
  // A skipped send (MAIL_DISABLED, wallet gate) returns no message id.
  return r?.messageId ? { ok: true, error: null, provider: 'email', providerMessageId: r.messageId } : fail('The email was not sent (mail is switched off or blocked)')
}
