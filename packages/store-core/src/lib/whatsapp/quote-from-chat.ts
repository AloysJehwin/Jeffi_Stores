import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { aiChat } from '@/lib/shared/ai-client'
import { storefrontAiAllowed } from '@/lib/shared/storefront-ai'
import { docServiceFetch } from '@/lib/documents/proxy'
import type { SessionRow } from '@/lib/support/sessions'
import { getMessage } from '@/lib/support/messages'
import type { AgentRef } from '@/lib/support/admin'
import type { CatalogMatch, ExtractedItem } from '@/lib/support/inbox-types'
import type { SupportMessage } from '@/lib/support/types'
import { matchItems } from '@/lib/support/wa-ai/catalog-match'
import { parseLooseJson } from '@/lib/support/wa-ai/analyze'
import { aiErrorMessage, NO_AI_PLAN_MESSAGE } from '@/lib/support/wa-ai/errors'
import { draftQuotation, QuoteDraftError, type QuoteItemInput } from '@/lib/support/wa-ai/quote-draft'
import { InboxError } from '@/lib/support/inbox/errors'
import { sendDocumentToChat } from '@/lib/support/inbox/send'
import type { AdminClaims } from '@/lib/support/inbox/documents'

// "AI → Quotation" on one or several chat messages: the AI summarises the request and lists the lines (qty, unit,
// specs), each is matched to the catalog and flagged for staff when it is not a clear match. Nothing is written
// until staff create the quotation; rates are always the catalog's, never the customer's words or the model's.

export type QuoteLineStatus = 'matched' | 'ambiguous' | 'unmatched'

export interface QuoteDraftLine {
  key: string
  text: string
  name: string
  qty: number | null
  unit: string | null
  specs: Record<string, string>
  matches: CatalogMatch[]
  pick: { productId: string; variantId: string | null } | null
  status: QuoteLineStatus
}

export interface QuoteDraft {
  summary: string
  lines: QuoteDraftLine[]
}

export const MAX_DRAFT_MESSAGES = 20
const MAX_LINES = 30
/** A match this good AND clearly ahead of the runner-up is taken as the pick. */
export const PICK_SCORE_MIN = 0.8
export const PICK_LEAD_MIN = 0.1

/** matched: one clear best match; ambiguous: several close (or a weak one); unmatched: nothing found. */
export function lineStatus(matches: Pick<CatalogMatch, 'score'>[]): QuoteLineStatus {
  if (!matches.length) return 'unmatched'
  const [best, next] = matches
  return best.score >= PICK_SCORE_MIN && (!next || best.score - next.score >= PICK_LEAD_MIN) ? 'matched' : 'ambiguous'
}

const PROMPT = [
  "You read what a customer asked for in a chat with an Indian retail/hardware shop on WhatsApp and prepare the lines of a quotation. The messages may be Tamil, Hindi, English or a mix, in native script or romanised (Tanglish, Hinglish): 'anna 2 kilo nail venum', 'bhaiya hammer 110 gram 5 piece'.",
  'Reply with JSON only:',
  '{"summary":"one or two sentences in English: what the customer wants","lines":[{"text":"the line as the customer wrote it","name":"normalised English product description","qty":number or null,"unit":"kg|g|pcs|m|... or null","specs":{"size":"13 mm","weight":"110 g"}}]}',
  'One line per distinct product asked for, in the order asked. Numbers may be words ("two", "ரெண்டு", "do") or digits: output digits. Put sizes, weights and other numbers with units in specs too.',
  'Never invent items, quantities or prices that are not in the messages, a transcript or the image text. qty null when no quantity was given. lines [] when no product was asked for.',
].join('\n')

const str = (v: unknown, max = 300): string | null => {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return s ? s.slice(0, max) : null
}
const qtyOf = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(/[,\s]/g, '')) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/** The model's JSON made safe: a summary and clean lines. */
export function normaliseQuoteRead(raw: Record<string, any> | null): { summary: string; lines: Array<Omit<ExtractedItem, 'matches'>> } | null {
  if (!raw) return null
  const lines = (Array.isArray(raw.lines) ? raw.lines : [])
    .map((i: any): Omit<ExtractedItem, 'matches'> | null => {
      const text = str(i?.text ?? i?.name)
      const name = str(i?.name) ?? text
      if (!text || !name) return null
      const specs: Record<string, string> = {}
      if (i.specs && typeof i.specs === 'object') for (const [k, v] of Object.entries(i.specs)) if (k && str(v, 60)) specs[k.slice(0, 30)] = str(v, 60)!
      return { text, name, qty: qtyOf(i.qty), unit: str(i.unit, 20), specs }
    })
    .filter(Boolean)
    .slice(0, MAX_LINES) as Array<Omit<ExtractedItem, 'matches'>>
  return { summary: str(raw.summary, 600) ?? '', lines }
}

/** What the selected messages say: their text, voice-note transcripts and the text read from their images. */
async function readable(session: SessionRow, ids: string[]): Promise<string> {
  const found = (await Promise.all([...new Set(ids)].map(id => getMessage(id)))).flatMap(l => (l && l.message.sessionId === session.id ? [l.message] : []))
  if (!found.length) throw new InboxError('Pick messages from this chat.', 400)
  const insights = await queryMany<{ message_id: string; image_text: string | null; transcript: string | null }>(
    `SELECT message_id::text AS message_id, image_text, transcript FROM support_ai_insights WHERE kind = 'message' AND message_id = ANY($1::uuid[])`,
    [found.map(m => m.id)]
  ).catch(() => [])
  const byMessage = new Map(insights.map(i => [i.message_id, i]))
  found.sort((a: SupportMessage, b: SupportMessage) => a.at.localeCompare(b.at))
  const blocks = found.map(m => {
    const ins = byMessage.get(m.id)
    const transcripts = m.attachments.map(a => a.transcript).filter(Boolean)
    const parts = [
      m.text.trim(),
      transcripts.length ? `Voice note, transcribed: ${transcripts.join(' ')}` : ins?.transcript ? `Voice note, transcribed: ${ins.transcript}` : '',
      ins?.image_text ? `Image, read by a vision model: ${ins.image_text}` : '',
    ].filter(Boolean)
    return parts.length ? `${m.sender === 'customer' ? 'Customer' : 'Staff'}:\n${parts.join('\n')}`.slice(0, 3000) : ''
  })
  const text = blocks.filter(Boolean).join('\n\n')
  if (!text.trim()) throw new InboxError('There is nothing to read in those messages.', 422)
  return text
}

export async function draftQuoteFromMessages(session: SessionRow, messageIds: string[]): Promise<QuoteDraft> {
  const text = await readable(session, messageIds.slice(0, MAX_DRAFT_MESSAGES))
  if (!(await storefrontAiAllowed().catch(() => false))) throw new InboxError(NO_AI_PLAN_MESSAGE, 403)
  let read: ReturnType<typeof normaliseQuoteRead>
  try {
    const r = await aiChat({
      feature: 'wa_inbox_quote',
      modelHint: 'fast',
      jsonMode: true,
      temperature: 0,
      maxTokens: 1800,
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: text },
      ],
    })
    read = normaliseQuoteRead(parseLooseJson<Record<string, any>>(r.content))
  } catch (err) {
    throw new InboxError(aiErrorMessage(err), (err as { name?: string } | null)?.name === 'AiWalletError' ? 402 : 502)
  }
  if (!read) throw new InboxError('The AI answered in a form that could not be read. Try again.', 502)
  const matched = await matchItems(read.lines)
  const lines: QuoteDraftLine[] = matched.map((l, i) => {
    const status = lineStatus(l.matches)
    const best = l.matches[0]
    return {
      key: `l${i}`,
      text: l.text,
      name: l.name,
      qty: l.qty,
      unit: l.unit,
      specs: l.specs,
      matches: l.matches,
      pick: status === 'matched' && best ? { productId: best.productId, variantId: best.variantId } : null,
      status,
    }
  })
  return { summary: read.summary, lines }
}

export interface CreateFromChatInput {
  items: QuoteItemInput[]
  notes?: string | null
  send: boolean
}

export interface CreatedFromChat {
  quotationId: string
  number: string
  editUrl: string
  message?: SupportMessage
}

/** Create the quotation (catalog rates), finalise it like the editor does, and with send=true put its PDF in the chat. */
export async function createQuotationFromChat(session: SessionRow, admin: AdminClaims, input: CreateFromChatInput, agent: AgentRef): Promise<CreatedFromChat> {
  const claims = { adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] }
  const draft = await draftQuotation({ session, admin: claims, items: input.items })
  const notes = (input.notes ?? '').trim().slice(0, 2000)
  // The editor's "finalise": the same PATCH with status final (the creator holds the draft lock, finalising ends it).
  const res = await docServiceFetch(`/admin/quotations/${draft.quotationId}`, claims, { method: 'PATCH', body: { status: 'final', ...(notes ? { notes } : {}) } })
  if (!res.ok) {
    const json: any = await res.json().catch(() => ({}))
    const why = typeof json?.error === 'string' ? json.error : 'it could not be finalised'
    throw new QuoteDraftError(`Quotation ${draft.number} was created as a draft, but ${why}. Finish it in the editor.`, res.status === 403 ? 403 : res.status === 423 ? 423 : 502)
  }
  const out: CreatedFromChat = { quotationId: draft.quotationId, number: draft.number, editUrl: draft.editUrl }
  if (input.send) {
    try {
      out.message = await sendDocumentToChat({ session, admin, agent }, { doc: 'quotation', id: draft.quotationId })
    } catch (err) {
      if (err instanceof InboxError) throw new InboxError(`Quotation ${draft.number} was created, but it could not be sent: ${err.message}`, err.status, err.code)
      throw err
    }
  }
  return out
}
