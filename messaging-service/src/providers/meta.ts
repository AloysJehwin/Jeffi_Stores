import { cloudErrorText, cloudMedia, cloudTemplate, cloudText, isMetaTemplateRef, parseMetaTemplateRef } from '@jeffi/api-contracts'
import { resilientFetch } from '@jeffi/resilience'
import { normalizePhone } from './twilio.js'
import type { SenderOverride } from './senders.js'

// Meta WhatsApp Cloud API (Graph) straight to a store's own number (tenant_messaging_senders provider 'meta': config
// access_token, phone_number_id, waba_id). Mirrors the app's lib/messaging/meta-graph.ts; messaging-service can't import store-core.
// The platform's own number (provider policy 'meta') reads META_WHATSAPP_PHONE_NUMBER_ID / META_WHATSAPP_TOKEN / META_WHATSAPP_WABA_ID.

const GRAPH_VERSION = () => process.env.META_GRAPH_VERSION || 'v27.0'
const graphUrl = () => `https://graph.facebook.com/${GRAPH_VERSION()}`
const TIMEOUT_MS = 20_000
const MAX_HEADER_BYTES = 16 * 1024 * 1024

export class MetaError extends Error {
  constructor(message: string, readonly status = 502, readonly code?: number) {
    super(message)
  }
}

interface Creds { token: string; phoneId: string; wabaId: string }

const env = (ov?: SenderOverride): Creds => ov
  ? { token: ov.config.access_token || '', phoneId: ov.config.phone_number_id || '', wabaId: ov.config.waba_id || '' }
  : { token: process.env.META_WHATSAPP_TOKEN || '', phoneId: process.env.META_WHATSAPP_PHONE_NUMBER_ID || '', wabaId: process.env.META_WHATSAPP_WABA_ID || '' }

export const metaWhatsAppConfigured = () => { const c = env(); return !!(c.token && c.phoneId) }

function creds(ov?: SenderOverride): Creds {
  const c = env(ov)
  if (!c.token || !c.phoneId) throw new Error(ov ? "This store's Meta WhatsApp number is missing its access token or phone number id" : 'Meta WhatsApp is not configured (META_WHATSAPP_PHONE_NUMBER_ID, META_WHATSAPP_TOKEN)')
  return c
}

type Json = Record<string, any>

async function graph<T = Json>(path: string, init: { method?: string; token: string; body?: unknown; query?: Record<string, string>; form?: FormData }): Promise<T> {
  const url = new URL(path.startsWith('http') ? path : `${graphUrl()}/${path.replace(/^\//, '')}`)
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v)
  const headers: Record<string, string> = { authorization: `Bearer ${init.token}` }
  let body: BodyInit | undefined
  if (init.form) body = init.form
  else if (init.body !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(init.body)
  }
  // Sends have their own breaker, so failing template calls never stop messages.
  const target = /\/(messages|media)$/.test(url.pathname) ? 'meta-graph' : 'meta-graph:manage'
  const res = await resilientFetch(target, url, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) }, { timeoutMs: 0 })
  const data: Json = await res.json().catch(() => ({}))
  if (!res.ok || data?.error) {
    const e = data?.error ?? {}
    throw new MetaError(cloudErrorText(e, `Meta returned HTTP ${res.status}`), res.status, e.code)
  }
  return data as T
}

/** Cloud API message body → wamid. */
export async function sendCloud(message: object, ov?: SenderOverride): Promise<string> {
  const c = creds(ov)
  const r = await graph<{ messages?: Array<{ id: string }> }>(`${c.phoneId}/messages`, { token: c.token, body: message })
  const id = r.messages?.[0]?.id
  if (!id) throw new MetaError('Meta returned no message id')
  return id
}

/** Uploads bytes for a send; returns the media id (valid 30 days). */
export async function uploadMedia(bytes: Buffer, mime: string, filename = 'file', ov?: SenderOverride): Promise<string> {
  const c = creds(ov)
  const form = new FormData()
  form.set('messaging_product', 'whatsapp')
  form.set('type', mime)
  form.set('file', new Blob([new Uint8Array(bytes)], { type: mime }), filename)
  const r = await graph<{ id?: string }>(`${c.phoneId}/media`, { token: c.token, form })
  if (!r.id) throw new MetaError('Meta returned no media id')
  return r.id
}

function waba(ov: SenderOverride) {
  const c = env(ov)
  if (!c.token || !c.wabaId) throw new Error("This store's Meta WhatsApp number is missing its access token or WABA id")
  return c
}

export async function createTemplate(ov: SenderOverride, definition: object): Promise<{ id: string; status: string; category?: string }> {
  const c = waba(ov)
  return graph(`${c.wabaId}/message_templates`, { token: c.token, body: definition })
}

export interface MetaTemplate { id: string; name: string; language: string; status: string; category?: string; rejected_reason?: string }

export async function listTemplates(ov: SenderOverride): Promise<MetaTemplate[]> {
  const c = waba(ov)
  const out: MetaTemplate[] = []
  let next: string | null = `${c.wabaId}/message_templates`
  let query: Record<string, string> | undefined = { fields: 'id,name,language,status,category,rejected_reason', limit: '200' }
  for (let page = 0; next && page < 20; page++) {
    const r: { data?: MetaTemplate[]; paging?: { next?: string } } = await graph(next, { token: c.token, query })
    out.push(...(r.data ?? []))
    next = r.paging?.next ?? null
    query = undefined
  }
  return out
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Meta's own count of the account's templates and its cap (250, or 6,000 once the business is verified); null when unsaid. */
export async function templateUsage(ov: SenderOverride): Promise<{ count: number | null; limit: number | null }> {
  const c = waba(ov)
  const r: { summary?: Record<string, unknown> } = await graph(`${c.wabaId}/message_templates`, {
    token: c.token, query: { summary: 'message_template_count,message_template_limit,total_count', fields: 'id', limit: '1' },
  })
  const s = r.summary ?? {}
  return { count: num(s.message_template_count) ?? num(s.total_count), limit: num(s.message_template_limit) }
}

/** The WABA's business verification ('verified', 'pending', ...), for the cap when the summary has no limit. */
export async function businessVerification(ov: SenderOverride): Promise<string | null> {
  const c = waba(ov)
  const r: { business_verification_status?: string } = await graph(c.wabaId, { token: c.token, query: { fields: 'business_verification_status' } })
  return r.business_verification_status ?? null
}

/** Resumable Upload API: a header sample for template review → the header_handle Meta wants. */
export async function uploadTemplateSample(ov: SenderOverride, bytes: Buffer, mime: string, filename: string): Promise<string> {
  const appId = (process.env.META_APP_ID || '').trim()
  if (!appId) throw new MetaError('META_APP_ID is not set', 503)
  const token = waba(ov).token
  const session = await graph<{ id?: string }>(`${appId}/uploads`, { token, query: { file_name: filename, file_length: String(bytes.length), file_type: mime, access_token: token } })
  if (!session.id) throw new MetaError('Meta returned no upload session')
  const res = await resilientFetch('meta-graph:manage', `${graphUrl()}/${session.id}`, {
    method: 'POST',
    headers: { authorization: `OAuth ${token}`, file_offset: '0' },
    body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }, { timeoutMs: 0 })
  const data: Json = await res.json().catch(() => ({}))
  if (!res.ok || !data.h) throw new MetaError(data?.error?.message || 'Meta upload failed', res.status)
  return String(data.h)
}

/** Downloads a header file from our short-lived signed URL (redirects followed), capped at 16 MB. */
async function fetchHeader(url: string, max = MAX_HEADER_BYTES): Promise<{ bytes: Buffer; mime: string }> {
  const res = await resilientFetch('media-fetch', url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) }, { timeoutMs: 0 })
  if (!res.ok) throw new MetaError(`Fetching the template header returned HTTP ${res.status}`, 422)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > max) throw new MetaError(`The file is larger than ${max / 1024 / 1024} MB`, 413)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length > max) throw new MetaError(`The file is larger than ${max / 1024 / 1024} MB`, 413)
  return { bytes, mime: (res.headers.get('content-type') || '').split(';')[0].trim() || 'application/octet-stream' }
}

const MIME_BY_EXT: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' }
const guessMime = (url: string, fallback?: string) => {
  if (fallback && fallback !== 'application/octet-stream') return fallback
  const ext = /\.([a-z0-9]+)(?:\?|$)/i.exec(new URL(url).pathname + '?')?.[1]?.toLowerCase()
  return (ext && MIME_BY_EXT[ext]) || fallback || 'application/octet-stream'
}

export function metaSendable(ref: string | undefined): boolean {
  return isMetaTemplateRef(ref)
}

/** contentSid is a `meta:<name>:<lang>` ref from wa_meta_templates; header: the document/image a header-media template carries. */
export async function sendWhatsApp(o: {
  to: string
  body?: string
  contentSid?: string
  variables?: Record<string, string>
  messageId: string
  header?: { url: string; mime?: string; filename?: string }
  /** The store's country, for a number without its calling code. */
  country?: string
}, ov?: SenderOverride): Promise<string> {
  creds(ov)
  const to = normalizePhone(o.to, o.country)
  if (!o.contentSid) return sendCloud(cloudText(to, o.body ?? ''), ov)
  if (!isMetaTemplateRef(o.contentSid)) throw new Error(`This WhatsApp template is not approved on your Meta number yet (${o.contentSid})`)
  const ref = parseMetaTemplateRef(o.contentSid)
  let headerMedia: { id: string; filename?: string } | undefined
  if (ref.header && o.header?.url) {
    const f = await fetchHeader(o.header.url)
    let mime = guessMime(o.header.url, o.header.mime || f.mime)
    let bytes = f.bytes
    if (ref.header.kind === 'image' && !['image/jpeg', 'image/png'].includes(mime)) { bytes = await toJpeg(bytes); mime = 'image/jpeg' }
    const filename = o.header.filename || (ref.header.kind === 'document' ? 'document.pdf' : 'file')
    headerMedia = { id: await uploadMedia(bytes, mime, filename, ov), filename: ref.header.kind === 'document' ? filename : undefined }
  }
  return sendCloud(cloudTemplate(to, ref, o.variables ?? {}, headerMedia ? { headerMedia } : {}), ov)
}


// ── free-form media (inside the 24h window) ──

const MB = 1024 * 1024
export type MetaMediaKind = 'image' | 'video' | 'audio' | 'document' | 'sticker'
export interface MetaMediaPlan { kind: MetaMediaKind; mime: string; convertToJpeg: boolean; asDocument: boolean }

const VIDEO = ['video/mp4', 'video/3gpp']
const AUDIO = ['audio/aac', 'audio/amr', 'audio/mpeg', 'audio/mp4', 'audio/ogg']

/** What WhatsApp accepts for a mime + size: image jpeg/png ≤5 MB (other images → JPEG), video mp4/3gpp ≤16 MB, audio aac/amr/mpeg/mp4/ogg ≤16 MB,
 *  a sticker only for webp ≤500 KB when asked, everything else (and what is too big or unsupported) a document ≤100 MB. Mirror of lib/shared/messaging/meta-provider.ts. */
export function metaMediaPlan(rawMime: string, size: number, opts: { sticker?: boolean } = {}): MetaMediaPlan {
  const mime = (rawMime || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream'
  const doc = (): MetaMediaPlan => {
    if (size > 100 * MB) throw new MetaError('WhatsApp documents are limited to 100 MB', 413)
    return { kind: 'document', mime, convertToJpeg: false, asDocument: true }
  }
  if (opts.sticker && mime === 'image/webp' && size <= 500 * 1024) return { kind: 'sticker', mime, convertToJpeg: false, asDocument: false }
  if (mime.startsWith('image/') && mime !== 'image/svg+xml') {
    const ok = mime === 'image/jpeg' || mime === 'image/png'
    return { kind: 'image', mime: ok ? mime : 'image/jpeg', convertToJpeg: !ok || size > 5 * MB, asDocument: false }
  }
  if (VIDEO.includes(mime) && size <= 16 * MB) return { kind: 'video', mime, convertToJpeg: false, asDocument: false }
  if (AUDIO.includes(mime) && size <= 16 * MB) return { kind: 'audio', mime, convertToJpeg: false, asDocument: false }
  return doc()
}

/** Any image sharp reads → a JPEG under 5 MB (flattened on white), recompressed and shrunk until it fits. */
export async function toJpeg(bytes: Buffer): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  for (const [quality, side] of [[85, 4096], [70, 2560], [55, 1600], [40, 1024]] as const) {
    const out = await sharp(bytes, { animated: false }).rotate().flatten({ background: '#ffffff' }).resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true }).jpeg({ quality }).toBuffer()
    if (out.length <= 5 * MB) return out
  }
  throw new MetaError('The image is too large for WhatsApp', 413)
}

const CAPTIONED = new Set<MetaMediaKind>(['image', 'video', 'document'])

/** One media message: bytes (or a URL fetched here) → Meta upload → the right Cloud API kind. Several attachments are several calls, text first. */
export async function sendMedia(o: { to: string; bytes?: Buffer; url?: string; mime?: string; filename?: string; caption?: string; sticker?: boolean; country?: string }, ov?: SenderOverride): Promise<string> {
  creds(ov)
  const to = normalizePhone(o.to, o.country)
  let bytes = o.bytes
  let mime = o.mime || ''
  if (!bytes) {
    if (!o.url) throw new Error('sendMedia needs bytes or a url')
    const f = await fetchHeader(o.url, 100 * MB)
    bytes = f.bytes
    mime = guessMime(o.url, o.mime || f.mime)
  }
  const plan = metaMediaPlan(mime, bytes.length, { sticker: o.sticker })
  if (plan.convertToJpeg) bytes = await toJpeg(bytes)
  const filename = o.filename || (plan.kind === 'document' ? 'document' : 'file')
  const id = await uploadMedia(bytes, plan.mime, filename, ov)
  if (plan.kind === 'sticker') return sendCloud({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/^\+/, ''), type: 'sticker', sticker: { id } }, ov)
  return sendCloud(cloudMedia(to, plan.kind as 'image' | 'video' | 'audio' | 'document', { id }, { caption: CAPTIONED.has(plan.kind) ? o.caption : undefined, filename: plan.kind === 'document' ? filename : undefined }), ov)
}
