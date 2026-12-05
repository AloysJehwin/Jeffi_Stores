import { outreachPool } from '../db'
import type { OutreachLanguage } from '../types'
import { perLanguage } from '../voice-catalog'

// WhatsApp lines and the transcript, split out of inbound.ts so the runtime does not import inbound (cycle).

export const OPT_OUT_CONFIRMATION: Record<OutreachLanguage, string> = perLanguage(t => t('whatsapp.optedOut'))

const FALLBACK_REPLY: Record<OutreachLanguage, string> = perLanguage(t => t('whatsapp.fallbackReply'))

export const fallbackLine = (lang: OutreachLanguage): string => FALLBACK_REPLY[lang] ?? FALLBACK_REPLY.en

const HISTORY = 12

export interface TranscriptMessage {
  role: 'user' | 'assistant'
  content: string
}

/** The last 12 WhatsApp messages as chat turns (same-role runs merged), starting with a user turn. */
export async function transcript(contactId: string): Promise<TranscriptMessage[]> {
  const r = await outreachPool().query(
    `SELECT direction, body FROM outreach_messages WHERE contact_id = $1 AND body IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT ${HISTORY}`,
    [contactId]
  )
  const out: TranscriptMessage[] = []
  for (const m of (r.rows as { direction: string; body: string }[]).reverse()) {
    const role = m.direction === 'in' ? 'user' : 'assistant'
    const content = String(m.body).slice(0, 2000)
    const last = out[out.length - 1]
    if (last && last.role === role) last.content += `\n\n${content}`
    else out.push({ role, content })
  }
  while (out.length && out[0].role !== 'user') out.shift()
  return out
}
