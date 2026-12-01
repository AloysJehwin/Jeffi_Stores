import 'server-only'
import { z } from 'zod'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { getTenantSender, PLATFORM_TENANT_ID } from '@/lib/messaging/tenant-senders'
import { MetaGraphError, sendCloudMessage } from '@/lib/messaging/meta-graph'
import { postMessage } from '@/lib/support/messages'
import { reportMetaAuthError } from '@/lib/messaging/meta-token'
import { chatPhone, isWhatsAppChat, windowOf } from '@/lib/support/inbox/common'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { takeChat } from '@/lib/whatsapp/products'
import type { AgentRef } from '@/lib/support/admin'
import type { SessionRow } from '@/lib/support/sessions'
import type { SupportMessage } from '@/lib/support/types'

// Staff-sent WhatsApp interactive messages (Meta Cloud API): up to 3 reply buttons, or a list of up to 10 rows.
// Customer taps come back as inbound 'interactive' messages whose title is the text (cloudInboundText).

export const BODY_MAX = 1024
export const FOOTER_MAX = 60
export const BUTTON_MAX = 20
export const BUTTONS_MAX = 3
export const LIST_BUTTON_MAX = 20
export const ROWS_MAX = 10
export const ROW_TITLE_MAX = 24
export const ROW_DESC_MAX = 72

const text = (max: number) => z.string().trim().min(1).max(max)
const footer = z.string().trim().max(FOOTER_MAX).nullish()

export const interactiveSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('button'),
    body: text(BODY_MAX),
    footer,
    buttons: z.array(text(BUTTON_MAX)).min(1).max(BUTTONS_MAX),
  }),
  z.object({
    type: z.literal('list'),
    body: text(BODY_MAX),
    footer,
    button: text(LIST_BUTTON_MAX),
    rows: z.array(z.object({ title: text(ROW_TITLE_MAX), description: z.string().trim().max(ROW_DESC_MAX).nullish() })).min(1).max(ROWS_MAX),
  }),
])

export type InteractiveInput = z.infer<typeof interactiveSchema>

function unique(titles: string[], what: string) {
  if (new Set(titles.map(t => t.toLowerCase())).size !== titles.length) throw new InboxError(`Each ${what} needs a different title.`, 400)
}

/** The Cloud API body. Reply ids are the position (b1.., r1..) so a tap maps back to the title. */
export function cloudInteractive(to: string, input: InteractiveInput) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/^\+/, ''), type: 'interactive' }
  const foot = input.footer ? { footer: { text: input.footer } } : {}
  if (input.type === 'button') {
    unique(input.buttons, 'button')
    return {
      ...base,
      interactive: {
        type: 'button',
        body: { text: input.body },
        ...foot,
        action: { buttons: input.buttons.map((title, i) => ({ type: 'reply', reply: { id: `b${i + 1}`, title } })) },
      },
    }
  }
  unique(input.rows.map(r => r.title), 'row')
  return {
    ...base,
    interactive: {
      type: 'list',
      body: { text: input.body },
      ...foot,
      action: {
        button: input.button,
        sections: [{ title: input.button, rows: input.rows.map((r, i) => ({ id: `r${i + 1}`, title: r.title, ...(r.description ? { description: r.description } : {}) })) }],
      },
    },
  }
}

/** What the thread and search show: the body, then each button or row title on its own line. */
export function interactiveText(input: InteractiveInput): string {
  const lines = input.type === 'button' ? input.buttons : input.rows.map(r => r.title)
  return [input.body, ...lines.map(l => `▫ ${l}`)].join('\n')
}

/** The Meta sender for the current store (its own number, else the platform's env on the flagship). */
async function metaSender(audience: 'admin' | 'customer'): Promise<{ token: string; phoneId: string }> {
  let tid: string
  try {
    tid = (await resolveTenantId()) ?? PLATFORM_TENANT_ID
  } catch {
    tid = PLATFORM_TENANT_ID
  }
  const own = await getTenantSender(tid, 'whatsapp', audience)
  const c = own ? (own.provider === 'meta' ? { token: own.config.access_token, phoneId: own.config.phone_number_id } : null) : tid === PLATFORM_TENANT_ID ? { token: process.env.META_WHATSAPP_TOKEN, phoneId: process.env.META_WHATSAPP_PHONE_NUMBER_ID } : null
  if (!c?.token || !c.phoneId) throw new InboxError('This store has no WhatsApp number connected through Meta.', 409, 'no_meta_sender')
  return { token: c.token, phoneId: c.phoneId }
}

/** Send the buttons or list into the chat (window open only) and record it as the agent's message. */
export async function sendInteractiveToChat(session: SessionRow, input: InteractiveInput, agent: AgentRef): Promise<SupportMessage> {
  if (!isWhatsAppChat(session) || session.wa_provider !== 'meta') throw new InboxError('Buttons only work in WhatsApp chats on the store number.', 400, 'not_meta')
  if (!windowOf(session).open) throw windowClosed()
  const phone = await chatPhone(session)
  if (!phone) throw new InboxError('This chat has no WhatsApp number.', 400)
  const body = cloudInteractive(phone, input)
  const { token, phoneId } = await metaSender('customer')
  let sid: string
  try {
    sid = await sendCloudMessage(phoneId, token, body)
  } catch (err) {
    await reportMetaAuthError(err)
    if (err instanceof MetaGraphError) throw new InboxError(err.message, 502)
    throw err
  }
  const chat = await takeChat(session, agent)
  // Already delivered above: inbound skips the relay; the sid keeps the status ticks working.
  return postMessage({ session: chat, sender: 'admin', adminId: agent.adminId, text: interactiveText(input), provider: 'meta', providerSid: sid, inbound: true })
}
