import { randomBytes } from 'node:crypto'
import { ConnectorRefused } from './connector-send'
import { addresses, asBool, googleNode, listOf, str, type GoogleSession } from './google-client'
import { SCOPES } from './google-token'
import { sendOnce } from './send-once'
import type { NodeResult } from '../types'
import type { NodeContext, NodeExecutor } from './types'

// Gmail nodes: send, reply in thread, search, get, label, mark read/unread. Each asks for the narrowest scope it needs
// (send: gmail.send; reading: gmail.readonly; labels and read state: gmail.modify). A dry run records sends instead of
// sending them (library/dry.ts); reads go out as usual.

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'
const MAX_SUBJECT = 300
const MAX_BODY = 200_000
const MAX_FILES = 5
const MAX_ATTACH_BYTES = 5 * 1024 * 1024
const MAX_TEXT_OUT = 20_000
const SYSTEM_LABELS = new Set(['INBOX', 'SENT', 'DRAFT', 'SPAM', 'TRASH', 'UNREAD', 'STARRED', 'IMPORTANT', 'CHAT', 'CATEGORY_PERSONAL', 'CATEGORY_SOCIAL', 'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS'])

const ok = (output: Record<string, unknown>): NodeResult => ({ kind: 'next', port: 'ok', output: { ok: true, ...output } })
const refuse = (code: string, message: string): never => {
  throw new ConnectorRefused(code, message)
}

// ---- MIME ----

export interface Attachment {
  filename: string
  mimeType: string
  data: Buffer
}

const clean = (v: string): string => v.replace(/[\r\n\0]+/g, ' ').trim()
const b64 = (b: Buffer | string): string => Buffer.from(b).toString('base64')
const wrap76 = (s: string): string => (s.match(/.{1,76}/g) ?? ['']).join('\r\n')
// eslint-disable-next-line no-control-regex
const needsWord = (s: string): boolean => /[^\x20-\x7e]/.test(s)
const word = (s: string): string => (needsWord(s) ? `=?UTF-8?B?${b64(s)}?=` : s)

/** The attachments a node was given: an array or JSON text of { filename, mimeType?, contentBase64 | content }. */
export function attachmentsOf(v: unknown): Attachment[] {
  let raw: unknown = v
  if (typeof raw === 'string') {
    const t = raw.trim()
    if (!t) return []
    try {
      raw = JSON.parse(t)
    } catch {
      return refuse('bad_attachments', 'Attachments must be a list of files')
    }
  }
  if (raw == null || raw === '') return []
  if (!Array.isArray(raw)) return refuse('bad_attachments', 'Attachments must be a list of files')
  if (raw.length > MAX_FILES) return refuse('too_many_attachments', `At most ${MAX_FILES} attachments`)
  let total = 0
  return raw.map(item => {
    const f = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
    const filename = clean(String(f.filename ?? f.name ?? '')).slice(0, 120).replace(/["\\/]/g, '_')
    const data = typeof f.contentBase64 === 'string' ? Buffer.from(f.contentBase64, 'base64') : typeof f.content === 'string' ? Buffer.from(f.content, 'utf8') : null
    if (!filename || !data || !data.length) return refuse('bad_attachments', 'Each attachment needs a filename and its content')
    total += data.length
    if (total > MAX_ATTACH_BYTES) return refuse('attachments_too_large', 'Attachments may be 5 MB in all')
    const mime = clean(String(f.mimeType ?? f.contentType ?? ''))
    return { filename, mimeType: /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream', data }
  })
}

export interface MimeInput {
  to: string[]
  cc?: string[]
  bcc?: string[]
  replyTo?: string[]
  subject: string
  body: string
  html?: boolean
  inReplyTo?: string
  references?: string
  attachments?: Attachment[]
  boundary?: string
}

/** An RFC 2822 message, header values cleaned of line breaks, bodies base64 so any text is safe. */
export function buildMime(m: MimeInput): string {
  const head = [`MIME-Version: 1.0`, `To: ${m.to.join(', ')}`]
  if (m.cc?.length) head.push(`Cc: ${m.cc.join(', ')}`)
  if (m.bcc?.length) head.push(`Bcc: ${m.bcc.join(', ')}`)
  if (m.replyTo?.length) head.push(`Reply-To: ${m.replyTo.join(', ')}`)
  head.push(`Subject: ${word(clean(m.subject))}`)
  if (m.inReplyTo) head.push(`In-Reply-To: ${clean(m.inReplyTo)}`)
  if (m.references) head.push(`References: ${clean(m.references)}`)
  const type = m.html ? 'text/html' : 'text/plain'
  const part = `Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(m.body))}`
  const files = m.attachments ?? []
  if (!files.length) return `${head.join('\r\n')}\r\n${part}\r\n`
  const boundary = m.boundary ?? `=_jeffi_${randomBytes(12).toString('hex')}`
  const parts = [part, ...files.map(f => `Content-Type: ${f.mimeType}; name="${word(f.filename)}"\r\nContent-Disposition: attachment; filename="${word(f.filename)}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(f.data))}`)]
  return `${head.join('\r\n')}\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n${parts.map(p => `--${boundary}\r\n${p}\r\n`).join('')}--${boundary}--\r\n`
}

const rawOf = (mime: string): string => Buffer.from(mime, 'utf8').toString('base64url')

// ---- reading messages ----

interface Part {
  mimeType?: string
  filename?: string
  body?: { data?: string; size?: number; attachmentId?: string }
  headers?: { name: string; value: string }[]
  parts?: Part[]
}
interface Message {
  id: string
  threadId?: string
  labelIds?: string[]
  snippet?: string
  payload?: Part
}

export const header = (m: Message, name: string): string => m.payload?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''

const decode = (d?: string): string => (d ? Buffer.from(d, 'base64url').toString('utf8') : '')

function htmlToText(h: string): string {
  // Each removal repeats until nothing changes, so pieces one pass leaves can't join into a new tag.
  let s = h
  let prev: string
  do {
    prev = s
    s = s.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
  } while (s !== prev)
  s = s.replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
  do {
    prev = s
    s = s.replace(/<[^>]+>/g, '')
  } while (s !== prev)
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The plain text of a message (its text/plain part, else its HTML as text) and its attachments' names. */
export function bodyOf(p: Part | undefined): { text: string; attachments: { filename: string; mimeType: string; size: number }[] } {
  let plain = ''
  let html = ''
  const attachments: { filename: string; mimeType: string; size: number }[] = []
  const walk = (x?: Part) => {
    if (!x) return
    if (x.filename) attachments.push({ filename: x.filename, mimeType: x.mimeType ?? '', size: x.body?.size ?? 0 })
    else if (x.mimeType === 'text/plain' && !plain) plain = decode(x.body?.data)
    else if (x.mimeType === 'text/html' && !html) html = decode(x.body?.data)
    for (const c of x.parts ?? []) walk(c)
  }
  walk(p)
  return { text: (plain || htmlToText(html)).slice(0, MAX_TEXT_OUT), attachments }
}

/** What a trigger, a search and Get message share about one message. */
export function summaryOf(m: Message): Record<string, unknown> {
  return { id: m.id, threadId: m.threadId ?? null, from: header(m, 'From'), to: header(m, 'To'), cc: header(m, 'Cc'), subject: header(m, 'Subject'), date: header(m, 'Date'), snippet: m.snippet ?? '', labels: m.labelIds ?? [] }
}

const META = 'format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID'
const messageId = (v: unknown): string => {
  const id = str(v, 100)
  if (!/^[A-Za-z0-9_-]{6,100}$/.test(id)) return refuse('message_id_required', 'A Gmail message id is required')
  return id
}

// ---- send ----

const REPLAYED: NodeResult = { kind: 'next', port: 'ok', output: { ok: true, replayed: true } }
const UNCONFIRMED: NodeResult = { kind: 'next', port: 'failed', output: { ok: false, error: 'send_unconfirmed' } }
const once = (ctx: NodeContext, send: () => Promise<NodeResult>) => sendOnce(ctx, { channel: 'other', replayed: REPLAYED, unconfirmed: UNCONFIRMED }, send)

function readBody(ctx: NodeContext): { body: string; html: boolean } {
  const body = String(ctx.config.body ?? '').trim().slice(0, MAX_BODY)
  if (!body) return refuse('empty_message', 'The message is empty')
  return { body, html: ctx.config.bodyType === 'html' }
}

export const gmailSend: NodeExecutor = googleNode('Gmail send', [SCOPES.gmailSend], async (g, ctx) => {
  const to = addresses(ctx.config.to)
  if (!to.length) refuse('to_required', 'Add a recipient')
  const subject = str(ctx.config.subject, MAX_SUBJECT)
  if (!subject) refuse('subject_required', 'A subject is required')
  const { body, html } = readBody(ctx)
  const mime = buildMime({ to, cc: addresses(ctx.config.cc), bcc: addresses(ctx.config.bcc), replyTo: addresses(ctx.config.replyTo, 5), subject, body, html, attachments: attachmentsOf(ctx.config.attachments) })
  return once(ctx, async () => {
    const r = await g.call('POST', `${API}/messages/send`, { raw: rawOf(mime) })
    return ok({ messageId: r.id ?? null, threadId: r.threadId ?? null })
  })
})

export const gmailReply: NodeExecutor = googleNode('Gmail reply', [SCOPES.gmailSend, SCOPES.gmailRead], async (g, ctx) => {
  const id = messageId(ctx.config.messageId)
  const { body, html } = readBody(ctx)
  const files = attachmentsOf(ctx.config.attachments)
  const orig: Message = await g.call('GET', `${API}/messages/${encodeURIComponent(id)}?${META}`)
  const msgId = header(orig, 'Message-ID')
  const to = addresses(header(orig, 'Reply-To') || header(orig, 'From'))
  let cc: string[] = []
  if (asBool(ctx.config.replyAll)) {
    const me = String((await g.call('GET', `${API}/profile`)).emailAddress ?? '').toLowerCase()
    cc = [...addresses(header(orig, 'To')), ...addresses(header(orig, 'Cc'))].filter(a => a.toLowerCase() !== me && !to.includes(a))
  }
  const subject = header(orig, 'Subject')
  const mime = buildMime({ to, cc, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`, body, html, inReplyTo: msgId, references: msgId, attachments: files })
  return once(ctx, async () => {
    const r = await g.call('POST', `${API}/messages/send`, { raw: rawOf(mime), threadId: orig.threadId })
    return ok({ messageId: r.id ?? null, threadId: r.threadId ?? orig.threadId ?? null })
  })
})

// ---- read ----

export const gmailSearch: NodeExecutor = googleNode('Gmail search', [SCOPES.gmailRead], async (g, ctx) => {
  const query = str(ctx.config.query, 500)
  const n = Number(ctx.config.maxResults)
  const max = Number.isInteger(n) ? Math.min(50, Math.max(1, n)) : 10
  const list = await g.call('GET', `${API}/messages?${new URLSearchParams({ q: query, maxResults: String(max) }).toString()}`)
  const ids: string[] = (Array.isArray(list.messages) ? list.messages : []).map((m: { id: string }) => m.id)
  const messages: Record<string, unknown>[] = []
  for (let i = 0; i < ids.length; i += 10) {
    const got = await Promise.all(ids.slice(i, i + 10).map(id => g.call('GET', `${API}/messages/${encodeURIComponent(id)}?${META}`) as Promise<Message>))
    messages.push(...got.map(summaryOf))
  }
  return ok({ count: messages.length, messages })
})

export const gmailGet: NodeExecutor = googleNode('Gmail get', [SCOPES.gmailRead], async (g, ctx) => {
  const id = messageId(ctx.config.messageId)
  const m: Message = await g.call('GET', `${API}/messages/${encodeURIComponent(id)}?format=full`, undefined, { maxAnswer: 512 * 1024 })
  const { text, attachments } = bodyOf(m.payload)
  return ok({ ...summaryOf(m), text, attachments })
})

// ---- labels and read state ----

async function labelIds(g: GoogleSession, names: string[]): Promise<string[]> {
  const out: string[] = []
  let table: Map<string, string> | null = null
  for (const name of names) {
    if (SYSTEM_LABELS.has(name.toUpperCase())) {
      out.push(name.toUpperCase())
      continue
    }
    if (!table) {
      const r = await g.call('GET', `${API}/labels`)
      table = new Map<string, string>()
      for (const l of (Array.isArray(r.labels) ? r.labels : []) as { id: string; name: string }[]) table.set(l.name.toLowerCase(), l.id)
    }
    const id = table.get(name.toLowerCase())
    if (!id) return refuse(`label_not_found:${name.slice(0, 60)}`, 'No such label')
    out.push(id)
  }
  return out
}

async function modify(g: GoogleSession, id: string, add: string[], remove: string[]): Promise<NodeResult> {
  const r = await g.call('POST', `${API}/messages/${encodeURIComponent(id)}/modify`, { addLabelIds: add, removeLabelIds: remove })
  return ok({ messageId: r.id ?? id, labels: r.labelIds ?? [] })
}

export const gmailLabel: NodeExecutor = googleNode('Gmail label', [SCOPES.gmailModify], async (g, ctx) => {
  const id = messageId(ctx.config.messageId)
  const add = listOf(ctx.config.add, 20)
  const remove = listOf(ctx.config.remove, 20)
  if (!add.length && !remove.length) refuse('labels_required', 'Name a label to add or remove')
  return modify(g, id, await labelIds(g, add), await labelIds(g, remove))
})

export const gmailMarkRead: NodeExecutor = googleNode('Gmail mark', [SCOPES.gmailModify], async (g, ctx) => {
  const id = messageId(ctx.config.messageId)
  return ctx.config.state === 'unread' ? modify(g, id, ['UNREAD'], []) : modify(g, id, [], ['UNREAD'])
})

export const GMAIL_EXECUTORS: Record<string, NodeExecutor> = {
  'gmail.send': gmailSend,
  'gmail.reply': gmailReply,
  'gmail.search': gmailSearch,
  'gmail.get': gmailGet,
  'gmail.label': gmailLabel,
  'gmail.mark_read': gmailMarkRead,
}

/** A message sent through the Gmail API for a tool or a node outside the workflow engine: the API call and nothing else. */
export async function sendMime(g: GoogleSession, m: MimeInput): Promise<{ id: string | null; threadId: string | null }> {
  const r = await g.call('POST', `${API}/messages/send`, { raw: rawOf(buildMime(m)) })
  return { id: r.id ?? null, threadId: r.threadId ?? null }
}

export const GMAIL_API = API
