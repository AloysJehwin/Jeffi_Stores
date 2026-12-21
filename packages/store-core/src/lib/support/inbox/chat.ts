import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { phone10 } from '@/lib/orders/by-phone'
import { sendByTemplate } from '@/lib/shared/send-by-template'
import { normalizeWhatsAppPhone } from '@/lib/shared/whatsapp'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { getTenantSender } from '@/lib/messaging/tenant-senders'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { chatAudience } from '@/lib/whatsapp/scope'
import { createSession, type SessionRow } from '../sessions'
import { postMessage } from '../messages'
import type { SupportMessage } from '../types'
import type { TemplateOption } from '../inbox-types'
import { chatPhone, chatProvider, isWhatsAppChat } from './common'
import { findUserByPhone } from './context'
import { InboxError } from './errors'
import { listInboxTemplates } from './templates'

/** Shown instead of the provider's raw failure for the common switched-off case. */
const OFF = 'WhatsApp is switched off for this store (Site Controls)'

/** The open WhatsApp chat for a phone (its account's, else a contact's), or a new one that staff answer. `via`: the
 *  number it is on: the store's own inbox (WhatsApp page), its customer-facing number (Support), or auto (the inbox
 *  when the store linked one). */
export async function findOrCreateWhatsAppChat(input: { phone: string; name?: string | null; via?: 'inbox' | 'customer' | 'auto' }): Promise<{ session: SessionRow; created: boolean }> {
  const e164 = normalizeWhatsAppPhone(input.phone)
  const p10 = phone10(e164)
  if (!e164 || p10.length < 10) throw new InboxError('Enter a valid phone number', 422)
  const inbox = input.via === 'inbox' || (input.via !== 'customer' && !!(await getTenantSender(await billingTenantId(), 'whatsapp', 'inbox').catch(() => null)))
  const provider = await getWhatsAppProvider(inbox ? 'inbox' : 'customer')
  if (!provider.configured) throw new InboxError(inbox ? 'Link your WhatsApp number in Conversations > WhatsApp first' : 'WhatsApp is not set up for this store yet', 409)
  const userId = await findUserByPhone(p10)
  const existing = await openWhatsAppChat(p10, userId, inbox)
  if (existing) return { session: existing, created: false }
  const session = await createSession({
    userId,
    channel: 'whatsapp',
    handler: 'human',
    contactPhone: e164,
    contactName: input.name?.trim() || null,
    waAudience: 'customer',
    waProvider: provider.name,
  })
  return { session, created: true }
}

/** The open WhatsApp chat for a 10-digit phone (its account's, else a contact's) on the inbox number or not. */
export function openWhatsAppChat(p10: string, userId: string | null, inbox: boolean): Promise<SessionRow | null> {
  return queryOne<SessionRow>(
    `SELECT * FROM support_sessions
      WHERE status = 'open' AND channel = 'whatsapp' AND (wa_provider IS NOT DISTINCT FROM 'meta') = $3
        AND (($1::uuid IS NOT NULL AND user_id = $1::uuid)
          OR (user_id IS NULL AND right(regexp_replace(COALESCE(contact_phone, ''), '\\D', '', 'g'), 10) = $2))
      ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1`,
    [userId, p10, inbox]
  )
}

/** The template's text with the numbered placeholders filled in (what the customer reads). */
export function renderTemplate(body: string, variables: Record<string, string>): string {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => variables[n] ?? '')
}

/** Send an approved template into a WhatsApp chat and record it in the thread. */
export async function sendTemplateToChat(
  session: SessionRow,
  agent: { adminId: string },
  input: { slug: string; variables: Record<string, string> }
): Promise<SupportMessage> {
  if (!isWhatsAppChat(session)) throw new InboxError('Templates can only be sent in WhatsApp chats', 422)
  const { templates } = await listInboxTemplates(chatAudience(session))
  const tpl: TemplateOption | undefined = templates.find(t => t.slug === input.slug)
  if (!tpl) throw new InboxError('That template is not available for this store', 404)
  if (!tpl.approved) throw new InboxError('That template is not approved yet, so it cannot be sent', 409)
  const variables: Record<string, string> = {}
  for (const key of tpl.variables) {
    const v = String(input.variables[key] ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim()
    if (!v) throw new InboxError('Fill in every field of the template', 422)
    variables[key] = v.slice(0, 1000)
  }
  const to = normalizeWhatsAppPhone(await chatPhone(session))
  if (!to) throw new InboxError('This chat has no WhatsApp number', 422)
  const result = await sendByTemplate({ channel: 'whatsapp', slug: tpl.slug, to, variables, audience: chatAudience(session) })
  if (result.status === 'failed' || result.status === 'skipped') {
    throw new InboxError(result.status === 'skipped' ? OFF : result.error || 'WhatsApp did not accept the message', 502)
  }
  return postMessage({
    session,
    sender: 'admin',
    adminId: agent.adminId,
    // messaging-service fills the slots; an older one returns the approved body with its {{n}} still in it.
    text: renderTemplate(result.body || tpl.body, variables),
    channel: 'whatsapp',
    status: 'sent',
    provider: await chatProvider(session),
    providerSid: result.providerSid ?? null,
    inbound: true,
  })
}
