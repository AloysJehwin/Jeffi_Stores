import 'server-only'
import { aiChat, type AiChatMessage } from '@/lib/shared/ai-client'
import { customerLanguage } from '@/lib/support/lang-detect'
import { languageLabel } from '@/lib/support/types'
import { getConversation, listMessages } from './store'
import { CHANNEL_LABEL } from './types'

// A suggested reply for the team, through the AI gateway (store pricing, charged to the platform). The agent edits
// and sends it; nothing goes to the owner from here.

export const DRAFT_FEATURE = 'owner_support_draft'
const HISTORY = 20

export async function draftReply(conversationId: string, authorName: string): Promise<string | null> {
  const conv = await getConversation(conversationId)
  if (!conv) return null
  const messages = (await listMessages(conversationId)).slice(-HISTORY)
  const transcript = messages
    .map(m => {
      const who = m.sender === 'owner' ? 'Owner' : m.sender === 'system' ? 'System' : m.kind === 'note' ? `Internal note (${m.authorName ?? 'team'})` : `Jeffi team (${m.authorName ?? 'team'})`
      return `${who}: ${m.body}`
    })
    .join('\n')
  const lang = customerLanguage(messages.filter(m => m.sender === 'owner' && m.kind === 'message').map(m => m.body), null)
  const system = `You draft replies for the Jeffi Stores platform support team. Jeffi Stores runs online stores, messaging and document APIs for Indian small businesses; the person writing is a store owner (our customer).
Write one reply the team member ${authorName} can send as is: friendly, plain, specific, short (under 120 words), no greeting fluff, no sign-off name, no promises about refunds, dates or prices that the conversation doesn't already state. If something needs checking, say what we'll check. Use internal notes as background only; never quote them.
Write it in ${languageLabel(lang)}, the language the owner writes in, in the script they use.
The reply goes out by ${CHANNEL_LABEL[conv.channel]}${conv.channel === 'whatsapp' ? ' (plain text, *bold* allowed, no markdown links)' : ''}.
Return only the reply text.`
  const context = [
    `Owner: ${conv.ownerName ?? conv.contactName ?? 'unknown'}${conv.ownerEmail ? ` <${conv.ownerEmail}>` : ''}`,
    conv.tenantName ? `Store: ${conv.tenantName} (${conv.tenantSlug})` : 'Store: not linked yet',
    conv.subject ? `Subject: ${conv.subject}` : null,
  ]
    .filter(Boolean)
    .join('\n')
  const chat: AiChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: `${context}\n\nConversation so far:\n${transcript || '(no messages)'}\n\nDraft the next reply from the Jeffi team.` },
  ]
  const r = await aiChat({ feature: DRAFT_FEATURE, modelHint: 'copy', cacheNamespace: 'platform', noCache: true, temperature: 0.4, maxTokens: 400, messages: chat })
  const text = (r.content ?? '').trim()
  return text || null
}
