import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { aiChat } from '@/lib/shared/ai-client'
import { currentBrandNameAsync, storeLocaleForPrompt } from '@/lib/catalog/brand'
import { storefrontAiAllowed } from '@/lib/shared/storefront-ai'
import { getSessionRow, updateSession } from '../sessions'
import { listMessages } from '../messages'
import { languageLabel } from '../types'
import { NO_AI_PLAN_MESSAGE } from './errors'

// A short briefing for whoever opens the chat: who, what they want, what is open, the next step.

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

/** Writes support_sessions.ai_summary and returns it. Throws a readable Error when AI is unavailable. */
export async function summarizeSession(sessionId: string): Promise<{ text: string; at: string }> {
  const session = await getSessionRow(sessionId)
  if (!session) throw new Error('Session not found')
  if (!(await storefrontAiAllowed().catch(() => false))) throw new Error(NO_AI_PLAN_MESSAGE)
  const [brand, loc] = await Promise.all([currentBrandNameAsync(), storeLocaleForPrompt()])
  const listed = await listMessages(sessionId, { limit: 60, brand })
  const chat = listed
    .map(l => l.message)
    .filter(m => m.sender !== 'system')
    .map(m => {
      const who = m.sender === 'customer' ? 'Customer' : m.sender === 'ai' || m.sender === 'bot' ? 'Assistant' : 'Staff'
      const files = m.attachments.map(a => `[${a.kind}${a.transcript ? `: ${clip(a.transcript, 200)}` : ''}]`).join(' ')
      return `${who}: ${[clip(m.text, 400), files].filter(Boolean).join(' ')}`
    })
    .filter(l => !/^\w+: $/.test(l))
    .join('\n')
  if (!chat.trim()) throw new Error('There is nothing in this chat to summarise yet.')

  const open = await queryMany<{ line: string }>(
    `SELECT 'Quotation ' || q.quote_number || ' sent, no answer yet' AS line
       FROM quotations q
      WHERE q.status = 'final' AND q.customer_response IS NULL AND q.converted_order_id IS NULL
        AND EXISTS (SELECT 1 FROM support_messages sm WHERE sm.session_id = $1 AND sm.entity_type = 'quotation' AND sm.entity_id = q.id)
      LIMIT 5`,
    [sessionId]
  ).catch(() => [])
  const waiting = await queryMany<{ line: string }>(
    `SELECT 'Suggested reply not sent yet (intent: ' || COALESCE(intent, '?') || ')' AS line
       FROM support_ai_insights WHERE session_id = $1 AND status = 'ready' AND reply IS NOT NULL ORDER BY created_at DESC LIMIT 3`,
    [sessionId]
  ).catch(() => [])

  const r = await aiChat({
    feature: 'wa_inbox_summary',
    modelHint: 'fast',
    temperature: 0.2,
    maxTokens: 400,
    messages: [
      {
        role: 'system',
        content: [
          `You brief a ${brand} staff member who is opening a WhatsApp chat with a customer (a shop in ${loc.country}).`,
          'Write 3 to 5 short lines in English, plain text, each starting with "- ": who the customer is, what they want, what is still open, the suggested next step.',
          'State only what the chat and the open items say; do not invent prices, dates or promises. Quote product names as written.',
          session.customer_lang && session.customer_lang !== 'en' ? `The customer writes in ${languageLabel(session.customer_lang)}.` : '',
        ].filter(Boolean).join('\n'),
      },
      { role: 'user', content: `Chat (oldest first):\n${chat}\n\nOpen items:\n${[...open, ...waiting].map(o => `- ${o.line}`).join('\n') || '- none known'}` },
    ],
  })
  const text = r.content.trim()
  if (!text) throw new Error('The AI returned an empty summary. Try again.')
  const at = new Date()
  await updateSession(sessionId, { ai_summary: text, ai_summary_at: at })
  return { text, at: at.toISOString() }
}
