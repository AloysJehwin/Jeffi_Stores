import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { aiChat, aiOcr, aiTranscribe, aiVision } from '@/lib/shared/ai-client'
import { storefrontAiAllowed } from '@/lib/shared/storefront-ai'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { getFileRow, readFileBytes } from '@/lib/drive/files'
import { phone10, phoneMatchSql } from '@/lib/orders/by-phone'
import { getSessionRow, type SessionRow } from '../sessions'
import { getMessage, listMessages } from '../messages'
import type { SupportMessage } from '../types'
import type { AiInsight, ExtractedItem, InboxIntent, PaymentReading } from '../inbox-types'
import { upsertMessageInsight, type InsightPatch } from './insights'
import { aiErrorMessage, NO_AI_PLAN_MESSAGE } from './errors'
import { matchItems } from './catalog-match'
import { matchPaymentIntent } from './payment'
import { suggestReply, type ReplyOrder } from './reply'

// Reads one customer message: voice notes are transcribed, images and PDFs read, then the words are classified and
// the items extracted and matched to the catalog, a reply suggested. Everything is saved on the message's insight
// (first 'pending', so the inbox shows "reading…").

const INTENTS: InboxIntent[] = ['product_enquiry', 'quote_request', 'order_status', 'payment_proof', 'complaint', 'greeting', 'other']
const MAX_BYTES = 12 * 1024 * 1024
const MAX_ITEMS = 12

export interface VisionReading {
  kind: 'product_photo' | 'handwritten_list' | 'payment_screenshot' | 'other'
  description: string
  items: Array<{ text: string; qty: number | null; unit: string | null }>
  payment: { utr: string | null; amount: number | null; payer: string | null; paidAt: string | null; app: string | null } | null
}

export interface Classified {
  intent: InboxIntent
  confidence: number
  lang: string | null
  items: Array<Omit<ExtractedItem, 'matches'>>
  orderRef: string | null
}

/** JSON out of a model answer: plain, in a code fence, with chatter around it, or cut off mid-way (closed up). */
export function parseLooseJson<T = Record<string, unknown>>(raw: string | null | undefined): T | null {
  if (!raw) return null
  let s = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const tryParse = (t: string) => {
    try {
      const v = JSON.parse(t)
      return v && typeof v === 'object' ? (v as T) : null
    } catch {
      return null
    }
  }
  const whole = tryParse(s)
  if (whole) return whole
  const start = s.indexOf('{')
  if (start < 0) return null
  s = s.slice(start)
  const end = s.lastIndexOf('}')
  if (end > 0) {
    const cut = tryParse(s.slice(0, end + 1))
    if (cut) return cut
  }
  // Cut off mid-way: close what is open, as is, or after dropping the unfinished tail.
  const closeUp = (t: string): string | null => {
    const stack: string[] = []
    let inStr = false
    for (let i = 0; i < t.length; i++) {
      const c = t[i]
      if (inStr) {
        if (c === '\\') i++
        else if (c === '"') inStr = false
      } else if (c === '"') inStr = true
      else if (c === '{') stack.push('}')
      else if (c === '[') stack.push(']')
      else if (c === '}' || c === ']') stack.pop()
    }
    if (inStr) return null
    return t.replace(/[,:\s]+$/, '') + stack.reverse().join('')
  }
  const lastCloser = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'))
  for (const t of [s, lastCloser > 0 ? s.slice(0, lastCloser + 1) : '', s.lastIndexOf(',') > 0 ? s.slice(0, s.lastIndexOf(',')) : '']) {
    const closed = t ? closeUp(t) : null
    const v = closed ? tryParse(closed) : null
    if (v) return v
  }
  return null
}

const str = (v: unknown, max = 300): string | null => {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return s ? s.slice(0, max) : null
}
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(/[,₹\s]/g, '')) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n >= 0 ? n : null
}

export function normaliseVision(raw: Record<string, any> | null): VisionReading | null {
  if (!raw) return null
  const kind = ['product_photo', 'handwritten_list', 'payment_screenshot', 'other'].includes(raw.kind) ? raw.kind : 'other'
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((i: any) => ({ text: str(i?.text ?? i?.name) ?? '', qty: num(i?.qty), unit: str(i?.unit, 20) }))
    .filter((i: { text: string }) => i.text)
    .slice(0, 40)
  const p = raw.payment && typeof raw.payment === 'object' ? raw.payment : null
  const payment = p
    ? { utr: str(p.utr, 40)?.replace(/\s+/g, '') ?? null, amount: num(p.amount), payer: str(p.payer, 80), paidAt: str(p.paid_at ?? p.paidAt, 40), app: str(p.app, 40) }
    : null
  return { kind, description: str(raw.description, 600) ?? '', items, payment: payment && (payment.utr || payment.amount) ? payment : null }
}

/** The classifier's JSON, made safe: known intent, 0..1 confidence, clean items. */
export function normaliseClassification(raw: Record<string, any> | null): Classified | null {
  if (!raw) return null
  const intent: InboxIntent = INTENTS.includes(raw.intent) ? raw.intent : 'other'
  const c = Number(raw.confidence)
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((i: any): Omit<ExtractedItem, 'matches'> | null => {
      const text = str(i?.text ?? i?.name)
      const name = str(i?.name) ?? text
      if (!text || !name) return null
      const specs: Record<string, string> = {}
      if (i.specs && typeof i.specs === 'object') for (const [k, v] of Object.entries(i.specs)) if (str(v, 60) && k) specs[k.slice(0, 30)] = str(v, 60)!
      return { text, name, qty: num(i.qty), unit: str(i.unit, 20), specs }
    })
    .filter(Boolean)
    .slice(0, MAX_ITEMS) as Array<Omit<ExtractedItem, 'matches'>>
  const lang = str(raw.lang, 10)?.toLowerCase().split(/[-_]/)[0] ?? null
  return { intent, confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.5, lang, items, orderRef: str(raw.order_ref, 40) }
}

const VISION_PROMPT = [
  'You read an image a customer sent to a shop on WhatsApp. The writing may be Tamil, Hindi, English or a mix.',
  'Reply with JSON only, no other text:',
  '{"kind":"product_photo|handwritten_list|payment_screenshot|other","description":"one or two sentences in English: what is shown (a product: what it is, brand and any size/model marks you can read)","items":[{"text":"the line as written","qty":number or null,"unit":"kg|g|pcs|... or null"}],"payment":{"utr":string or null,"amount":number in rupees or null,"payer":string or null,"paid_at":string or null,"app":string or null} or null}',
  'items: only for a list (handwritten or printed), one entry per line, in the order written. payment: only for a payment screenshot (UPI/bank app); utr is the transaction / UTR / reference number exactly as shown, never guess a digit.',
  'Use null for anything you cannot clearly see.',
].join('\n')

const CLASSIFY_PROMPT = [
  'You read a customer\'s WhatsApp message to an Indian retail/hardware shop and extract what they want. Reply with JSON only:',
  '{"intent":"product_enquiry|quote_request|order_status|payment_proof|complaint|greeting|other","confidence":0..1,"lang":"ISO 639-1 code of the language the customer writes in (ta, hi, en, te, kn, ml, mr, bn, gu, pa, ur, or)","items":[{"text":"as the customer wrote it","name":"normalised English product description","qty":number or null,"unit":"kg|g|pcs|m|... or null","specs":{"size":"13 mm","weight":"110 g"}}],"order_ref":"order number they mention or null"}',
  'Messages mix Tamil, Hindi and English, in native script or romanised (Tanglish, Hinglish): "anna 2 kilo nail venum", "bhaiya hammer 110 gram hai kya". Understand all of them; "name" is always English.',
  'Understand local units and words: kilo/kg, gram/gm/g, inch, mm, dozen (qty 12 pcs only if they ask a dozen of one thing: use qty 1 unit "dozen"), piece/nos/pcs/no. Numbers may be written in words ("two", "ரெண்டு", "do", "paanch") or digits: always output digits.',
  'product_enquiry: asks about an item, price or availability. quote_request: wants a quotation / price list for several items or a bulk or business order. order_status: asks where an order is. payment_proof: says they paid or sends a payment. complaint: unhappy, damaged or wrong goods, refund. greeting: only hello / thanks / good morning. other: anything else.',
  'items: one per distinct thing asked for (a list becomes several items); put numbers+units like sizes and weights in specs too. [] when no product is mentioned. Never invent items that are not in the message, voice note, image or document.',
  'confidence: how sure you are about the intent (0.9+ only when it is unambiguous).',
].join('\n')

interface AttachmentRow {
  id: string
  drive_file_id: string | null
  kind: string
  mime_type: string
  name: string
  size_bytes: string
}

interface Media {
  transcript: string | null
  imageText: string | null
  docText: string | null
  vision: VisionReading | null
  notes: string[]
  problems: string[]
}

const baseMime = (m: string) => m.split(';')[0].trim().toLowerCase()

async function fileBytes(a: AttachmentRow): Promise<Buffer | null> {
  if (!a.drive_file_id || Number(a.size_bytes) > MAX_BYTES) return null
  const f = await getFileRow(a.drive_file_id)
  return f ? readFileBytes(f) : null
}

function isWallet(err: unknown) {
  return (err as { name?: string } | null)?.name === 'AiWalletError'
}

async function readMedia(m: SupportMessage): Promise<Media> {
  const out: Media = { transcript: null, imageText: null, docText: null, vision: null, notes: [], problems: [] }
  const rows = await queryMany<AttachmentRow>(
    `SELECT id::text, drive_file_id::text, kind, mime_type, name, size_bytes::text FROM support_message_attachments WHERE message_id = $1 ORDER BY created_at`,
    [m.id]
  )
  let images = 0
  const transcripts: string[] = []
  const imageTexts: string[] = []
  for (const a of rows) {
    const mime = baseMime(a.mime_type)
    try {
      if (a.kind === 'audio') {
        const bytes = await fileBytes(a)
        if (!bytes) continue
        const r = await aiTranscribe({ audio: bytes, mimeType: mime, feature: 'wa_inbox_transcribe' })
        const text = r.text.trim()
        if (!text) {
          out.problems.push('The voice note could not be transcribed.')
          continue
        }
        transcripts.push(text)
        await query(`UPDATE support_message_attachments SET transcript = $2 WHERE id = $1`, [a.id, text])
      } else if (a.kind === 'image') {
        // WhatsApp stickers are webp; they carry no request.
        if (mime === 'image/webp' || /sticker/i.test(a.name) || images >= 3) continue
        const bytes = await fileBytes(a)
        if (!bytes) continue
        images++
        const r = await aiVision([bytes.toString('base64')], VISION_PROMPT, undefined, { feature: 'wa_inbox_vision' })
        if (!r.ok) {
          out.problems.push(r.error ? `The image could not be read: ${r.error}` : 'The image could not be read.')
          continue
        }
        const v = normaliseVision(parseLooseJson<Record<string, any>>(r.text)) ?? { kind: 'other' as const, description: r.text.trim().slice(0, 600), items: [], payment: null }
        if (!out.vision || (v.payment && !out.vision.payment) || (v.items.length && !out.vision.items.length)) out.vision = v
        imageTexts.push([v.description, ...v.items.map(i => `- ${i.qty ?? ''}${i.unit ? ` ${i.unit}` : ''} ${i.text}`.replace(/\s+/g, ' '))].filter(Boolean).join('\n'))
      } else if (a.kind === 'pdf') {
        if (out.docText) continue
        const bytes = await fileBytes(a)
        if (!bytes) continue
        const r = await aiOcr(bytes.toString('base64'), 'application/pdf', { feature: 'wa_inbox_vision' })
        if (!r.ok || !r.text.trim()) out.problems.push('The document could not be read.')
        else out.docText = r.text.trim().slice(0, 4000)
      } else if (a.kind === 'doc' && /^(text\/(plain|csv)|application\/csv)$/.test(mime)) {
        const bytes = await fileBytes(a)
        if (bytes) out.docText = (out.docText ? `${out.docText}\n` : '') + bytes.toString('utf8').slice(0, 4000)
      } else if (a.kind === 'video') {
        out.notes.push('The customer also sent a video (not analysed).')
      }
    } catch (err) {
      if (isWallet(err)) throw err
      out.problems.push(err instanceof Error ? err.message : 'An attachment could not be read.')
    }
  }
  out.transcript = transcripts.join('\n') || null
  out.imageText = imageTexts.join('\n\n') || null
  return out
}

async function recentChat(sessionId: string, excludeId: string): Promise<string> {
  const listed = await listMessages(sessionId, { limit: 12 })
  return listed
    .map(l => l.message)
    .filter(x => x.id !== excludeId && x.sender !== 'system')
    .slice(-8)
    .map(x => `${x.sender === 'customer' ? 'Customer' : 'Staff'}: ${(x.text || (x.attachments.length ? `[${x.attachments[0].kind}]` : '')).slice(0, 300)}`)
    .join('\n')
}

async function classify(m: SupportMessage, media: Media, chat: string): Promise<Classified> {
  const parts = [
    `Latest customer message:\n${m.text.trim().slice(0, 2000) || '(no text)'}`,
    media.transcript ? `Voice note, transcribed:\n${media.transcript.slice(0, 2000)}` : '',
    media.imageText ? `Image, read by a vision model (kind: ${media.vision?.kind ?? 'other'}):\n${media.imageText.slice(0, 2500)}` : '',
    media.docText ? `Document text:\n${media.docText}` : '',
    media.notes.join('\n'),
    chat ? `Recent chat, oldest first:\n${chat}` : '',
  ].filter(Boolean)
  const r = await aiChat({
    feature: 'wa_inbox_analyze',
    modelHint: 'fast',
    jsonMode: true,
    temperature: 0,
    maxTokens: 1200,
    messages: [
      { role: 'system', content: CLASSIFY_PROMPT },
      { role: 'user', content: parts.join('\n\n') },
    ],
  })
  const c = normaliseClassification(parseLooseJson<Record<string, any>>(r.content))
  if (!c) throw new Error('The AI answered in a form that could not be read. Try again.')
  return c
}

/** The customer's not-yet-delivered orders (for "where is my order" replies). */
async function openOrders(session: SessionRow): Promise<ReplyOrder[]> {
  const p10 = phone10(session.contact_phone)
  const rows = await queryMany<{ order_number: string; status: string; payment_status: string | null; total_amount: string }>(
    `SELECT o.order_number, o.status, o.payment_status, o.total_amount::text
       FROM orders o
      WHERE o.draft_of_id IS NULL AND o.status NOT IN ('draft', 'cancelled', 'delivered', 'returned')
        AND (($1::uuid IS NOT NULL AND o.user_id = $1::uuid) OR ($2 <> '' AND ${phoneMatchSql('o.customer_phone', '$2')}))
      ORDER BY o.created_at DESC LIMIT 3`,
    [session.user_id, p10.length === 10 ? p10 : '']
  ).catch(() => [])
  return rows.map(r => ({ number: r.order_number, status: r.status, paymentStatus: r.payment_status, total: Number(r.total_amount) }))
}

async function customerName(session: SessionRow): Promise<string | null> {
  if (session.user_id) {
    const u = await queryOne<{ first_name: string | null }>(`SELECT first_name FROM users WHERE id = $1`, [session.user_id]).catch(() => null)
    if (u?.first_name) return u.first_name
  }
  return session.contact_name || null
}

async function fail(sessionId: string, messageId: string, error: string, extra: InsightPatch = {}): Promise<AiInsight> {
  return upsertMessageInsight(sessionId, messageId, { ...extra, status: 'failed', error })
}

/**
 * Read a customer message now. Returns its insight ('ready', or 'failed' with the reason), or null when the
 * session or message isn't there or isn't the customer's.
 */
export async function analyzeMessage(sessionId: string, messageId: string): Promise<AiInsight | null> {
  const session = await getSessionRow(sessionId)
  const listed = await getMessage(messageId)
  if (!session || !listed || listed.message.sessionId !== sessionId || listed.message.sender !== 'customer') return null
  const m = listed.message

  await upsertMessageInsight(sessionId, messageId, {
    status: 'pending', error: null, intent: null, confidence: null, lang: null, transcript: null, imageText: null,
    items: [], payment: null, reply: null, replyProducts: [], entity: null,
  })

  let partial: InsightPatch = {}
  try {
    if (!(await storefrontAiAllowed().catch(() => false))) return await fail(sessionId, messageId, NO_AI_PLAN_MESSAGE)

    const media = await readMedia(m)
    partial = { transcript: media.transcript, imageText: media.imageText }
    const hasContent = !!(m.text.trim() || media.transcript || media.imageText || media.docText)
    if (!hasContent) {
      if (media.problems.length) return await fail(sessionId, messageId, media.problems[0], partial)
      // Only a video, sticker or file nobody can read: nothing to classify.
      return await upsertMessageInsight(sessionId, messageId, { ...partial, intent: 'other', confidence: 0.3, lang: m.lang ?? session.customer_lang, status: 'ready' })
    }

    const c = await classify(m, media, await recentChat(sessionId, messageId))
    const vp = media.vision?.payment ?? null
    let intent = c.intent
    let confidence = c.confidence
    if (vp || media.vision?.kind === 'payment_screenshot') {
      intent = 'payment_proof'
      if (vp) confidence = Math.max(confidence, 0.9)
    }
    const lang = c.lang ?? m.lang ?? session.customer_lang
    const payment: PaymentReading | null = vp
      ? { utr: vp.utr, amount: vp.amount, payer: vp.payer, paidAt: vp.paidAt, app: vp.app, intent: await matchPaymentIntent(session, vp.amount) }
      : null

    // A handwritten list the classifier left empty still has its lines.
    const raw = c.items.length || !media.vision?.items.length ? c.items : media.vision.items.slice(0, MAX_ITEMS).map(i => ({ text: i.text, name: i.text, qty: i.qty, unit: i.unit, specs: {} }))
    const wantsItems = intent === 'product_enquiry' || intent === 'quote_request'
    const items = wantsItems ? await matchItems(raw) : raw.map(i => ({ ...i, matches: [] }))
    const replyProducts = wantsItems ? items.map(i => i.matches[0]).filter((x): x is NonNullable<typeof x> => !!x).slice(0, 3) : []
    partial = { ...partial, intent, confidence, lang, items, payment, replyProducts }

    const orders = intent === 'order_status' ? await openOrders(session) : []
    const ref = c.orderRef?.replace(/^#/, '').toLowerCase()
    const asked = ref ? orders.filter(o => o.number.toLowerCase().includes(ref)) : []
    const reply = await suggestReply({
      intent,
      brand: await currentBrandNameAsync(),
      customerName: await customerName(session),
      lang,
      items,
      orders: asked.length ? asked : orders,
      customerText: [m.text, media.transcript].filter(Boolean).join('\n'),
    })
    return await upsertMessageInsight(sessionId, messageId, { ...partial, reply, status: 'ready', error: null })
  } catch (err) {
    console.error('[wa-ai] analyze failed', err instanceof Error ? err.message : err)
    return fail(sessionId, messageId, aiErrorMessage(err), partial)
  }
}
