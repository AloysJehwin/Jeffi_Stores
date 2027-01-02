import 'server-only'
import { z } from 'zod'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { normalizeWhatsAppPhone } from '@/lib/shared/whatsapp'
import { phone10 } from '@/lib/orders/by-phone'
import { agentReply, type AgentRef } from '@/lib/support/admin'
import { postMessage } from '@/lib/support/messages'
import { getSessionRow } from '@/lib/support/sessions'
import type { SupportMessage } from '@/lib/support/types'
import { findOrCreateWhatsAppChat, openWhatsAppChat, sendTemplateToChat } from '@/lib/support/inbox/chat'
import { windowOf } from '@/lib/support/inbox/common'
import { findUserByPhone } from '@/lib/support/inbox/context'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { addNote } from '@/lib/support/inbox/notes'
import { listInboxTemplates } from '@/lib/support/inbox/templates'
import { ANY_TEMPLATES, type PhoneChatInfo, type TextState } from './types'

// Writing to a number from the admin's own WhatsApp number (the customer audience), about a record: the chat is a
// Support chat. Free text only inside the 24 h window; outside it an approved template opens the chat.

const SETUP: Partial<Record<TextState, string>> = { no_number: '/admin/settings?tab=numbers', off: '/admin/settings/site-controls' }
const chatHref = (id: string) => `/admin/support?s=${id}`

/** The first of these that can be sent now, else the first there is. */
async function openTemplate(slugs: readonly string[]): Promise<PhoneChatInfo['template']> {
  const { templates } = await listInboxTemplates('customer')
  const found = slugs.flatMap(slug => templates.find(x => x.slug === slug) ?? [])
  const t = found.find(x => x.approved) ?? found[0]
  return t ? { slug: t.slug, approved: t.approved, body: t.body } : null
}

/** Whether this number can be written to from here, its open chat, and the template that starts one. */
export async function phoneChat(phone: string | null, templates: readonly string[] = ANY_TEMPLATES): Promise<Omit<PhoneChatInfo, 'customer'>> {
  const e164 = normalizeWhatsAppPhone(phone ?? '')
  const state: TextState =
    !e164 || phone10(e164).length < 10
      ? 'no_phone'
      : !(await getFeatureFlags()).whatsappEnabled
        ? 'off'
        : !(await getWhatsAppProvider('customer').catch(() => null))?.configured
          ? 'no_number'
          : 'ready'
  if (state !== 'ready') return { state, setupHref: SETUP[state] ?? null, chat: null, templates, template: null }
  const p10 = phone10(e164)
  const open = await openWhatsAppChat(p10, await findUserByPhone(p10), false)
  return {
    state,
    setupHref: null,
    chat: open ? { id: open.id, href: chatHref(open.id), windowOpen: windowOf(open).open, expiresAt: windowOf(open).expiresAt } : null,
    templates,
    // messaging-service down: the panel's template picker says so itself.
    template: await openTemplate(templates).catch(() => null),
  }
}

export const phoneChatSchema = z
  .object({
    text: z.string().trim().max(4096).optional(),
    template: z.object({ slug: z.string().min(1).max(120), variables: z.record(z.string(), z.string().max(1000)).default({}) }).optional(),
  })
  .refine(b => !!b.template || !!b.text, { message: 'Write a message or pick a template' })

export interface SentToPhone {
  sessionId: string
  href: string
  message: SupportMessage
  sent: 'text' | 'template'
}

/** Opens (or reuses) the number's chat and sends: the edited text when the 24 h window is open (409 window_closed if
 *  not), else the template. `about` says in the chat what it is about; `note` stands before a text kept for later. */
export async function sendToPhone(
  agent: AgentRef,
  to: PhoneChatInfo['customer'],
  input: z.infer<typeof phoneChatSchema>,
  what: { about: string; note: string; templates?: readonly string[]; entity?: { type: 'order' | 'quotation'; id: string } }
): Promise<SentToPhone> {
  if (input.template && !(what.templates ?? ANY_TEMPLATES).includes(input.template.slug)) throw new InboxError('That template does not fit this record', 422)
  const { session } = await findOrCreateWhatsAppChat({ phone: to.phone ?? '', name: to.name, via: 'customer' })
  const out = { sessionId: session.id, href: chatHref(session.id) }
  const text = input.text?.trim() ?? ''
  if (input.template) {
    const message = await sendTemplateToChat(session, agent, input.template)
    const fresh = (await getSessionRow(session.id)) ?? session
    await postMessage({ session: fresh, sender: 'system', text: what.about, lang: 'en', inbound: true, ...(what.entity ? { entityType: what.entity.type, entityId: what.entity.id } : {}) })
    // The text waits for the customer's reply; a note keeps it at hand in the chat.
    if (text) await addNote(session.id, agent, `${what.note}: ${text}`)
    return { ...out, message, sent: 'template' }
  }
  if (!windowOf(session).open) throw windowClosed()
  const message = await agentReply(session, agent, { text, attachments: [], autoTranslate: false, ...(what.entity ? { entity: what.entity } : {}) })
  return { ...out, message, sent: 'text' }
}

/** Why nothing can be sent, as the answer of a route. */
export const REFUSED: Partial<Record<TextState, () => InboxError>> = {
  off: () => new InboxError('WhatsApp is switched off for this store (Site Controls)', 409, 'channel_off'),
  no_number: () => new InboxError('WhatsApp is not set up for this store yet', 409, 'no_number'),
}
