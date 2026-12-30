import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { sendAuditedMail, mailShell, escapeHtml } from '@/lib/email/shared'
import { currentBrandNameAsync, storeBaseUrlAsync } from '@/lib/catalog/brand'
import { openReplyContextSafe } from '@/lib/replies/context'
import { withReplyContext } from '@/lib/replies/scope'
import { mailFor } from '@/lib/email/recipient'
import { payloadText } from './whatsapp'
import { setMessageStatus } from './messages'
import type { SessionRow } from './sessions'
import type { SupportMessage } from './types'

// Agent/AI replies to a customer who wrote by email: an email back on the same thread, with a
// Reply-To that brings their answer into this chat.

async function customerEmail(s: SessionRow): Promise<string | null> {
  if (s.contact_email) return s.contact_email
  if (!s.user_id) return null
  const u = await queryOne<{ email: string | null }>(`SELECT email FROM users WHERE id = $1`, [s.user_id])
  return u?.email ?? null
}

export async function relayToEmail(s: SessionRow, m: SupportMessage, textForCustomer: string): Promise<void> {
  const to = await customerEmail(s)
  if (!to) {
    await setMessageStatus(m.id, 'failed', 'No email address for this customer')
    return
  }
  const [brand, base, extra, last] = await Promise.all([
    currentBrandNameAsync(),
    storeBaseUrlAsync().catch(() => ''),
    payloadText(m.payloads),
    queryOne<{ email_message_id: string | null }>(
      `SELECT email_message_id FROM support_messages WHERE session_id = $1 AND sender = 'customer' AND email_message_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
      [s.id]
    ),
  ])
  const text = [textForCustomer, extra].filter(Boolean).join('\n\n').trim()
  const mail = await mailFor('email.supportRelay', { kind: 'customer', userId: s.user_id, email: to })
  const ticket = s.ticket_number
  const chat = base ? await mail.url(`${base}/support`) : '/support'
  const files = m.attachments.length
    ? `<p class="muted">${mail.t.markup('attachments', { count: m.attachments.length, link: c => `<a href="${chat}">${c}</a>` })}</p>`
    : ''
  const html = mailShell({
    brand,
    ...mail.frame,
    kicker: ticket ? mail.t('kickerTicket', { ticket }) : mail.t('kicker'),
    title: mail.t('title', { name: m.senderName || brand }),
    content: `<p style="white-space:pre-wrap;">${escapeHtml(text || mail.t('newMessage'))}</p>${files}
      <p class="muted">${mail.t('replyToContinue')}</p>`,
  })
  const subject = s.email_subject
    ? /^re:/i.test(s.email_subject) ? s.email_subject : `Re: ${s.email_subject}`
    : ticket ? mail.t('subjectTicket', { brand, ticket }) : mail.t('subject', { brand })
  const opened = await openReplyContextSafe({ scenario: 'support', entityType: 'support_sessions', entityId: s.id, userId: s.user_id, email: to })
  const scope = opened ? { contextId: opened.context.id, replyTo: opened.replyTo, entityType: 'support_sessions', entityId: s.id } : null
  try {
    await withReplyContext(scope, () =>
      sendAuditedMail({
        to,
        subject,
        html,
        text,
        kind: 'support_reply',
        entityType: 'support_sessions',
        entityId: s.id,
        userId: s.user_id,
        locale: mail.locale,
        inReplyTo: last?.email_message_id ? `<${last.email_message_id}>` : undefined,
      })
    )
    await setMessageStatus(m.id, 'sent')
  } catch (err) {
    await setMessageStatus(m.id, 'failed', err instanceof Error ? err.message.slice(0, 200) : 'Email send failed')
  }
}
