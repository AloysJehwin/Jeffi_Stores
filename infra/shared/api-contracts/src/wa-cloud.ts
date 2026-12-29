// WhatsApp Cloud API message bodies, as AWS End User Messaging Social passes them through to Meta
// (SendWhatsAppMessage takes the Cloud API JSON as a blob). Shared by the app and messaging-service.

/**
 * An AWS template reference: `aws:<metaName>:<lang>`, optionally followed by `|h=<slot>:<kind>` for a
 * header media slot and `|b=<slot>@<index>` per URL button with a variable. The numbered slots are
 * the planSlots() layout, so the same variable map serves Twilio and AWS. `|otp` marks an
 * AUTHENTICATION template with a copy-code button: sends repeat the code ({{1}}) as button 0's parameter.
 */
export interface AwsTemplateRef {
  name: string
  lang: string
  header?: { slot: string; kind: 'image' | 'video' | 'document' }
  buttons: Array<{ slot: string; index: number }>
  otp?: boolean
}

export function isAwsTemplateRef(ref: string | null | undefined): boolean {
  return !!ref && ref.startsWith('aws:')
}

export function formatAwsTemplateRef(r: AwsTemplateRef): string {
  let s = `aws:${r.name}:${r.lang}`
  if (r.header) s += `|h=${r.header.slot}:${r.header.kind}`
  for (const b of r.buttons) s += `|b=${b.slot}@${b.index}`
  if (r.otp) s += '|otp'
  return s
}

export function parseAwsTemplateRef(ref: string): AwsTemplateRef {
  const [head, ...parts] = ref.split('|')
  const m = /^(?:aws|meta):([a-z0-9_]+):([A-Za-z_]{2,8})$/.exec(head)
  if (!m) throw new Error(`invalid AWS template ref: ${ref}`)
  const out: AwsTemplateRef = { name: m[1], lang: m[2], buttons: [] }
  for (const p of parts) {
    const h = /^h=(\d+):(image|video|document)$/.exec(p)
    if (h) out.header = { slot: h[1], kind: h[2] as 'image' | 'video' | 'document' }
    const b = /^b=(\d+)@(\d+)$/.exec(p)
    if (b) out.buttons.push({ slot: b[1], index: Number(b[2]) })
    if (p === 'otp') out.otp = true
  }
  return out
}

/** A template on a store's own WhatsApp Business Account, sent straight through the Meta Cloud API: same grammar as
 *  the AWS ref with a `meta:` prefix (messaging-service wa_meta_templates.ref). */
export function isMetaTemplateRef(ref: string | null | undefined): boolean {
  return !!ref && ref.startsWith('meta:')
}

export function formatMetaTemplateRef(r: AwsTemplateRef): string {
  return `meta:${formatAwsTemplateRef(r).slice(4)}`
}

export const parseMetaTemplateRef = parseAwsTemplateRef

const base = (to: string) => ({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/^\+/, '') })

export function cloudText(to: string, body: string) {
  return { ...base(to), type: 'text', text: { preview_url: true, body } }
}

export type CloudMediaKind = 'image' | 'video' | 'audio' | 'document'

/** Media by uploaded id (preferred) or by link. Audio takes no caption; documents carry a filename. `voice` sends
 *  audio as a voice note (mono OGG/Opus only). */
export function cloudMedia(to: string, kind: CloudMediaKind, ref: { id?: string; link?: string }, opts: { caption?: string; filename?: string; voice?: boolean } = {}) {
  const obj: Record<string, string | boolean> = ref.id ? { id: ref.id } : { link: ref.link! }
  if (opts.caption && kind !== 'audio') obj.caption = opts.caption.slice(0, 1024)
  if (opts.filename && kind === 'document') obj.filename = opts.filename.slice(0, 240)
  if (opts.voice && kind === 'audio') obj.voice = true
  return { ...base(to), type: kind, [kind]: obj }
}

/** Blue ticks on a customer's message; `typing` also shows "typing…" to them (until we reply, at most ~25 s). */
export function cloudRead(messageId: string, opts: { typing?: boolean } = {}) {
  return { messaging_product: 'whatsapp', status: 'read', message_id: messageId, ...(opts.typing ? { typing_indicator: { type: 'text' } } : {}) }
}

export function cloudLocation(to: string, loc: { lat: number; lng: number; name?: string | null; address?: string | null }) {
  return { ...base(to), type: 'location', location: { latitude: loc.lat, longitude: loc.lng, ...(loc.name ? { name: loc.name.slice(0, 1000) } : {}), ...(loc.address ? { address: loc.address.slice(0, 1000) } : {}) } }
}

/** Contact cards: a formatted name and phone numbers each. */
export function cloudContacts(to: string, contacts: Array<{ name: string; phones: string[] }>) {
  return {
    ...base(to),
    type: 'contacts',
    contacts: contacts.map(c => {
      const parts = c.name.trim().split(/\s+/)
      return { name: { formatted_name: c.name.trim(), first_name: parts[0] || c.name.trim(), ...(parts.length > 1 ? { last_name: parts.slice(1).join(' ') } : {}) }, phones: c.phones.map(p => ({ phone: p, type: 'CELL' })) }
    }),
  }
}

/** Header media uploaded to the Cloud API (`id`, plus a document's filename) instead of a link in the variable map. */
export interface CloudHeaderMedia {
  id?: string
  link?: string
  filename?: string
}

/** A template send from the numbered variable map (body slots in order, header media, URL buttons). */
export function cloudTemplate(to: string, ref: AwsTemplateRef, vars: Record<string, string>, opts: { headerMedia?: CloudHeaderMedia } = {}) {
  const special = new Set([ref.header?.slot, ...ref.buttons.map(b => b.slot)].filter(Boolean) as string[])
  const bodyKeys = Object.keys(vars)
    .filter(k => /^\d+$/.test(k) && !special.has(k))
    .sort((a, b) => Number(a) - Number(b))
  const components: any[] = []
  const hm = opts.headerMedia
  if (ref.header && (hm?.id || hm?.link)) {
    const media: Record<string, string> = hm.id ? { id: hm.id } : { link: hm.link! }
    if (hm.filename && ref.header.kind === 'document') media.filename = hm.filename.slice(0, 240)
    components.push({ type: 'header', parameters: [{ type: ref.header.kind, [ref.header.kind]: media }] })
  } else if (ref.header && vars[ref.header.slot]) {
    components.push({ type: 'header', parameters: [{ type: ref.header.kind, [ref.header.kind]: { link: vars[ref.header.slot] } }] })
  }
  if (bodyKeys.length) {
    components.push({ type: 'body', parameters: bodyKeys.map(k => ({ type: 'text', text: String(vars[k] ?? '') })) })
  }
  for (const b of ref.buttons) {
    if (vars[b.slot] === undefined) continue
    components.push({ type: 'button', sub_type: 'url', index: String(b.index), parameters: [{ type: 'text', text: String(vars[b.slot]) }] })
  }
  if (ref.otp && vars['1'] !== undefined) {
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(vars['1']) }] })
  }
  return { ...base(to), type: 'template', template: { name: ref.name, language: { code: ref.lang }, ...(components.length ? { components } : {}) } }
}

export function cloudMediaKind(mime: string): CloudMediaKind {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  return 'document'
}

// ── inbound (the Meta webhook entry AWS forwards through SNS) ──

export interface CloudInboundMessage {
  id: string
  from: string
  timestamp: string
  type: string
  text?: { body: string }
  image?: { id: string; mime_type?: string; caption?: string }
  video?: { id: string; mime_type?: string; caption?: string }
  audio?: { id: string; mime_type?: string }
  document?: { id: string; mime_type?: string; caption?: string; filename?: string }
  sticker?: { id: string; mime_type?: string }
  button?: { text?: string; payload?: string }
  interactive?: { type: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } }
  location?: { latitude: number; longitude: number; name?: string; address?: string }
  reaction?: { message_id?: string; emoji?: string }
  contacts?: Array<{ name?: { formatted_name?: string }; phones?: Array<{ phone?: string; wa_id?: string }> }>
  /** A cart sent from the catalog (type 'order'); product_retailer_id is the catalog item id (our SKU). */
  order?: { catalog_id?: string; text?: string; product_items?: Array<{ product_retailer_id?: string; quantity?: number | string; item_price?: number | string; currency?: string }> }
  /** type 'edit': the customer edited an earlier message. The new content sits in `message` (same shape as a message). */
  edit?: { original_message_id?: string; message_id?: string; message?: Partial<CloudInboundMessage> }
  /** type 'revoke': the customer deleted an earlier message for everyone (coexistence numbers). */
  revoke?: { original_message_id?: string; message_id?: string }
  /** Set when the customer used "reply" on one of our messages: that message's id. `referred_product`: they asked
   *  about a catalog product ("Message business" on a product). */
  context?: { from?: string; id?: string; referred_product?: { catalog_id?: string; product_retailer_id?: string } }
}

export interface CloudError {
  code?: number | string
  title?: string
  message?: string
  error_user_msg?: string
  error_data?: { details?: string }
}

// What the sender can do about Meta's commonest refusals; anything else keeps Meta's own words.
const CLOUD_ERRORS: Record<number, string> = {
  131042: "Meta refused it because of a payment problem on the WhatsApp Business account. Add or fix the payment method in Meta Business Suite → WhatsApp Manager → Billing, then send again. Replies inside the 24-hour window are free and still go out.",
  131047: 'More than 24 hours have passed since the customer last wrote, so only an approved template can be sent.',
  131026: "WhatsApp could not deliver it: the number may not be on WhatsApp, or the customer's app may be out of date.",
  131049: 'Meta held this marketing message back so the customer does not get too many business messages. Try later, or use a utility template.',
  131050: 'The customer has turned off marketing messages from this business.',
  131056: 'Too many messages to this customer in a short time. Wait a moment, then try again.',
  131048: "Meta limited sending from this number after customer feedback. Check the number's quality rating in WhatsApp Manager.",
  130429: "Meta's sending rate limit was reached. Try again shortly.",
  131031: 'Meta has locked the WhatsApp Business account. Check Account quality in WhatsApp Manager.',
  368: 'Meta has temporarily blocked the account for a policy issue. Check Account quality in WhatsApp Manager.',
  132000: "The template's fields do not match what Meta approved. Check the values filled in.",
  132001: 'Meta has no approved version of this template in this language yet.',
  132012: "A template field is in the wrong format for what Meta approved.",
  132015: 'Meta has paused this template for low quality. Edit it, or send another.',
  132016: 'Meta has disabled this template. Send another one.',
  133010: 'This WhatsApp number is not registered with the Cloud API. Reconnect it in WhatsApp settings.',
  190: 'The WhatsApp access token has expired. Reconnect WhatsApp in settings.',
}

/** A Meta (or AWS-forwarded) WhatsApp error in words the sender can act on: known codes say what to fix. */
export function cloudErrorText(e: CloudError | null | undefined, fallback = 'WhatsApp did not accept the message'): string {
  const known = e?.code != null ? CLOUD_ERRORS[Number(e.code)] : undefined
  if (known) return known
  const own = e?.error_user_msg || e?.error_data?.details || e?.title || e?.message
  return own || (e?.code != null ? `WhatsApp error ${e.code}` : fallback)
}

export interface CloudStatus {
  id: string
  status: 'sent' | 'delivered' | 'read' | 'failed' | string
  timestamp?: string
  recipient_id?: string
  errors?: CloudError[]
  pricing?: { billable?: boolean; category?: string; pricing_model?: string }
}

export interface CloudWebhookValue {
  metadata?: { display_phone_number?: string; phone_number_id?: string }
  contacts?: Array<{ wa_id: string; profile?: { name?: string } }>
  messages?: CloudInboundMessage[]
  statuses?: CloudStatus[]
}

/** A message the business sent from the WhatsApp Business app on a coexistence number (field smb_message_echoes). */
export interface CloudEchoMessage extends CloudInboundMessage {
  /** The customer it went to. */
  to: string
}

/** Past chats Meta sends after coexistence onboarding (field `history`), in chunks per phase. */
export interface CloudHistoryChunk {
  metadata?: { phase?: number; chunk_order?: number; progress?: number }
  threads?: Array<{ id: string; messages?: Array<CloudInboundMessage & { to?: string; history_context?: { status?: string } }> }>
  errors?: Array<{ code?: number; title?: string; message?: string }>
}

/** The WhatsApp Business app's contacts (field smb_app_state_sync). */
export interface CloudStateSync {
  type?: 'contact' | string
  contact?: { full_name?: string; first_name?: string; phone_number?: string }
  action?: 'add' | 'remove' | string
  metadata?: { timestamp?: string }
}

/** field message_template_status_update. */
export interface CloudTemplateStatus {
  event?: string
  message_template_id?: number | string
  message_template_name?: string
  message_template_language?: string
  reason?: string | null
}

export interface CloudWebhookChange {
  field: string
  value: CloudWebhookValue & {
    message_echoes?: CloudEchoMessage[]
    history?: CloudHistoryChunk[]
    state_sync?: CloudStateSync[]
  } & CloudTemplateStatus & Record<string, unknown>
}

/** Every change of one webhook entry with its field (Meta's webhook: messages, smb_message_echoes, history,
 *  smb_app_state_sync, message_template_status_update, account_update...). */
export function cloudWebhookChanges(entry: unknown): CloudWebhookChange[] {
  const e = typeof entry === 'string' ? JSON.parse(entry) : entry
  const changes = (e as any)?.changes
  if (!Array.isArray(changes)) return []
  return changes.filter((c: any) => c?.value && typeof c.field === 'string').map((c: any) => ({ field: c.field, value: c.value }))
}

/** Flatten a webhook entry (object or JSON string) into its `value` blocks. */
export function cloudWebhookValues(entry: unknown): CloudWebhookValue[] {
  const e = typeof entry === 'string' ? JSON.parse(entry) : entry
  const changes = (e as any)?.changes
  if (!Array.isArray(changes)) return []
  return changes.filter((c: any) => c?.value).map((c: any) => c.value as CloudWebhookValue)
}

/** The text a customer sent, for any inbound type (captions, button and list replies included). */
export function cloudInboundText(m: CloudInboundMessage): string {
  return (
    m.text?.body ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    (m.location ? [m.location.name, m.location.address, `${m.location.latitude},${m.location.longitude}`].filter(Boolean).join(' · ') : '') ??
    ''
  )
}

/** The media item on an inbound message, if any. */
export function cloudInboundMedia(m: CloudInboundMessage): { id: string; mime: string; filename?: string } | null {
  const it = m.image ?? m.video ?? m.audio ?? m.document ?? m.sticker
  if (!it?.id) return null
  return { id: it.id, mime: it.mime_type || 'application/octet-stream', filename: (m.document as any)?.filename }
}
