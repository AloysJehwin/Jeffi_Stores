import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { logMessage } from '@/lib/shared/message-log'
import { logActivity } from '@/lib/shared/activity'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { sendFreeTextWhatsApp } from '@/lib/shared/whatsapp'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { cloudInboundText, type CloudHistoryChunk, type CloudInboundMessage } from '@jeffi/api-contracts'
import { downloadMedia } from '@/lib/messaging/meta-graph'
import { reportMetaAuthError } from '@/lib/messaging/meta-token'
import { getTenantSender, updateSenderMeta, type SenderAudience } from '@/lib/messaging/tenant-senders'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { storeFile } from '@/lib/drive/files'
import { supportFolder } from '@/lib/drive/folders'
import { closeSession, createSession, openContactSession, openSessionFor, updateSession, type SessionRow } from '@/lib/support/sessions'
import { openWhatsAppChat } from '@/lib/support/inbox/chat'
import { messageIdByProviderSid, postMessage, setReactions, type AttachmentInput } from '@/lib/support/messages'
import { updateWaChat } from '@/lib/whatsapp/chats'
import { settleCustomerLang } from '@/lib/support/translate'
import type { CartPayload, SupportMessage, SupportPayload } from '@/lib/support/types'
import { getTranslator } from '@jeffi/i18n/load'
import { recipientLocale } from '@/lib/messaging/recipient-locale'

// One inbound WhatsApp message, from either provider's webhook: opt-out commands, then the
// customer's support chat (their account's, or a contact-only one for unknown numbers), media
// copied into the Drive. The caller schedules the AI reply.

export interface InboundMedia {
  ref: string
  mime: string
  filename?: string | null
  /** The message type (image, video, audio, document, sticker): names the file and the failure note. */
  kind?: string
}

export interface InboundWhatsApp {
  provider: 'twilio' | 'aws' | 'meta'
  providerSid: string | null
  from: string
  to: string
  text: string
  profileName?: string | null
  media: InboundMedia[]
  /** The number that received it: customer (shoppers) or ecom (the flagship's store-owner number). */
  audience?: 'customer' | 'ecom'
  /** The provider id of the message this one swiped-to-reply (Cloud API context.id). */
  replyToSid?: string | null
  /** A shared location or contacts, beside the text. */
  payloads?: SupportPayload[]
}

const STOP_CMDS = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'END', 'QUIT'])
const START_CMDS = new Set(['START', 'UNSTOP', 'SUBSCRIBE'])

const bare = (addr: string) => addr.replace(/^whatsapp:/i, '').trim()

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov',
  'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr',
  'application/pdf': 'pdf',
}
const MEDIA_LABEL: Record<string, string> = { image: 'photo', sticker: 'sticker', video: 'video', audio: 'voice note', document: 'document' }
const MEDIA_PREFIX: Record<string, string> = { image: 'photo', sticker: 'sticker', video: 'video', audio: 'voice', document: 'file' }
const bareMime = (m: string | null | undefined) => (m || '').split(';')[0].trim().toLowerCase()

function mediaName(item: InboundMedia, sid: string | null, mime: string): string {
  if (item.filename) return item.filename
  const tail = (sid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(-8) || Date.now().toString(36)
  const ext = MIME_EXT[mime]
  const prefix = item.kind === 'audio' && !/ogg|opus/.test(mime) ? 'audio' : MEDIA_PREFIX[item.kind ?? ''] ?? 'file'
  return `${prefix}-${tail}${ext ? `.${ext}` : ''}`
}

type Download = (ref: string) => Promise<{ bytes: Buffer; mime: string }>

/** Copy a message's media into the chat's Drive folder; what could not be saved comes back as a note for the text. */
async function storeInboundMedia(p: { session: SessionRow; items: InboundMedia[]; sid: string | null; userId: string | null; download: Download }): Promise<{ attachments: AttachmentInput[]; note: string }> {
  const attachments: AttachmentInput[] = []
  const failed: string[] = []
  if (!p.items.length) return { attachments, note: '' }
  const folderId = await supportFolder(p.session.ticket_number, p.session.id)
  for (const item of p.items.slice(0, 10)) {
    try {
      const got = await p.download(item.ref)
      const mime = [item.mime, got.mime].map(bareMime).find(m => m && m !== 'application/octet-stream') || 'application/octet-stream'
      const f = await storeFile({ bytes: got.bytes, name: mediaName(item, p.sid, mime), mime, folderId, source: 'whatsapp', userId: p.userId, maxBytes: 25 * 1024 * 1024 })
      attachments.push({ driveFileId: f.id, kind: f.kind, mime: f.mime_type, name: f.name, size: Number(f.size_bytes), width: f.width, height: f.height })
    } catch (err) {
      failed.push(MEDIA_LABEL[item.kind ?? ''] ?? 'file')
      console.error('[support] inbound media failed', err instanceof Error ? err.message : err)
    }
  }
  return { attachments, note: failed.map(l => `[could not save the ${l}]`).join(' ') }
}

/** The store's Meta token for downloading media (its inbox WhatsApp row, in the current tenant). */
async function metaDownloader(): Promise<Download> {
  const tenantId = await billingTenantId()
  const sender = await getTenantSender(tenantId, 'whatsapp', 'inbox')
  const token = sender?.provider === 'meta' ? sender.config.access_token : ''
  return async ref => {
    if (!token) throw new Error('no Meta token for this store')
    try {
      return await downloadMedia(ref, token)
    } catch (e) {
      await reportMetaAuthError(e)
      throw e
    }
  }
}

const withNote = (text: string, note: string) => (note ? (text ? `${text}\n${note}` : note) : text)
const digitsOf = (v: string) => v.replace(/\D/g, '')
const KNOWN_TYPES = new Set(['text', 'button', 'interactive', 'image', 'video', 'audio', 'document', 'sticker', 'location', 'contacts', 'order'])

/** The text of any inbound Cloud API message: captions, button/list titles, a location with its map link, shared contacts. */
export function cloudMessageText(m: CloudInboundMessage): string {
  if (m.type === 'location' && m.location) {
    const where = [m.location.name, m.location.address].filter(Boolean).join(' ')
    return `\u{1F4CD} ${where}`.trim() + `\nhttps://maps.google.com/?q=${m.location.latitude},${m.location.longitude}`
  }
  if (m.type === 'contacts' || m.contacts?.length) {
    return (m.contacts ?? [])
      .map(c => `Contact: ${[c.name?.formatted_name, ...(c.phones ?? []).map(p => p.phone || p.wa_id)].filter(Boolean).join(' ')}`)
      .join('\n') || 'Contact: (shared a contact)'
  }
  if (m.type === 'order') {
    const n = m.order?.product_items?.length ?? 0
    return m.order?.text?.trim() || `Cart: ${n} item(s)`
  }
  const text = cloudInboundText(m)
  if (text) return text
  if (!KNOWN_TYPES.has(m.type)) return m.type === 'unsupported' ? '[unsupported message type]' : `[unsupported message type: ${m.type}]`
  return ''
}

/** The structured side of a message: a location, shared contacts, a catalog cart or the product the customer asked about
 *  (the text keeps the map link / names / their own words for plain readers). */
export function cloudMessagePayloads(m: CloudInboundMessage): SupportPayload[] {
  const out: SupportPayload[] = []
  if (m.type === 'location' && m.location && Number.isFinite(Number(m.location.latitude)) && Number.isFinite(Number(m.location.longitude))) {
    out.push({ type: 'location', lat: Number(m.location.latitude), lng: Number(m.location.longitude), name: m.location.name ?? null, address: m.location.address ?? null })
  }
  if ((m.type === 'contacts' || m.contacts?.length) && m.contacts?.length) {
    out.push({
      type: 'contacts',
      contacts: m.contacts.map(c => ({ name: c.name?.formatted_name || 'Contact', phones: (c.phones ?? []).map(p => p.phone || p.wa_id || '').filter(Boolean) })),
    })
  }
  if (m.type === 'order' && m.order) {
    const items = (m.order.product_items ?? []).filter(i => i.product_retailer_id).map(i => ({
      retailerId: String(i.product_retailer_id),
      quantity: Number(i.quantity) > 0 ? Number(i.quantity) : 1,
      price: i.item_price != null && Number.isFinite(Number(i.item_price)) ? Number(i.item_price) : null,
      currency: i.currency ?? null,
      productId: null, variantId: null, name: null, sku: null, imageUrl: null,
    }))
    const cur = items.find(i => i.currency)?.currency ?? null
    const priced = items.filter(i => i.price != null)
    out.push({
      type: 'cart', catalogId: m.order.catalog_id ?? null, note: m.order.text?.trim() || null, items,
      total: priced.length ? Math.round(priced.reduce((s, i) => s + i.quantity * (i.price as number), 0) * 100) / 100 : null,
      currency: cur,
    })
  }
  const ref = m.context?.referred_product
  if (ref?.product_retailer_id) {
    out.push({ type: 'product_ref', catalogId: ref.catalog_id ?? null, retailerId: String(ref.product_retailer_id), productId: null, variantId: null, name: null, imageUrl: null, price: null, url: null })
  }
  return out
}

/** Carts and product references name catalog items by SKU: fill them in from the catalog. */
async function resolveCatalogPayloads(payloads: SupportPayload[] | undefined): Promise<SupportPayload[] | undefined> {
  if (!payloads?.some(p => p.type === 'cart' || p.type === 'product_ref')) return payloads
  const { resolveCart, catalogByRetailerId } = await import('@/lib/whatsapp/cart')
  const out: SupportPayload[] = []
  for (const p of payloads) {
    try {
      if (p.type === 'cart') out.push(await resolveCart(p as CartPayload))
      else if (p.type === 'product_ref') {
        const c = (await catalogByRetailerId([p.retailerId])).get(p.retailerId)
        out.push(c ? { ...p, productId: c.productId, variantId: c.variantId, name: c.name, imageUrl: c.imageUrl, price: c.price, url: c.url } : p)
      } else out.push(p)
    } catch (err) {
      console.error('[support] catalog payload failed', err instanceof Error ? err.message : err)
      out.push(p)
    }
  }
  return out
}

/** The chat message a customer's quote points at (by the provider id WhatsApp reports). */
async function quotedId(sessionId: string, sid: string | null | undefined): Promise<string | null> {
  if (!sid) return null
  const r = await messageIdByProviderSid(sid).catch(() => null)
  return r && r.sessionId === sessionId ? r.id : null
}

/** A reaction from the customer (or from the business app, as an echo) on a message we know by its provider id; '' removes it. */
export async function handleWhatsAppReaction(r: { targetSid: string | null | undefined; emoji: string | null | undefined; side: 'customer' | 'business' }): Promise<boolean> {
  if (!r.targetSid) return false
  const target = await messageIdByProviderSid(r.targetSid)
  if (!target) return false
  return !!(await setReactions(target.id, r.side, (r.emoji ?? '').trim()))
}

const HISTORY_PLACEHOLDER: Record<string, string> = {
  image: '[photo]', video: '[video]', audio: '[voice note]', sticker: '[sticker]', location: '[location]', contacts: '[contact]',
}

/** History import stores no media: a placeholder names what was sent (the caption follows it). */
export function cloudHistoryText(m: CloudInboundMessage): string {
  const text = cloudMessageText(m)
  if (m.type === 'document') return [`[document: ${m.document?.filename || 'file'}]`, text].filter(Boolean).join(' ')
  const ph = HISTORY_PLACEHOLDER[m.type]
  if (!ph) return text
  return m.type === 'location' || m.type === 'contacts' ? text || ph : [ph, text].filter(Boolean).join(' ')
}

async function findUserByLast10(last10: string): Promise<string | null> {
  if (!last10) return null
  const user = await queryOne<{ id: string }>(
    `SELECT id FROM users WHERE right(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1
      ORDER BY (SELECT count(*) FROM orders o WHERE o.user_id = users.id) DESC, created_at DESC LIMIT 1`,
    [last10]
  )
  return user?.id ?? null
}

/** The contact's newest meta WhatsApp chat, whatever its status: one thread per contact (the row the list shows). */
async function latestMetaSession(userId: string | null, last10: string): Promise<SessionRow | null> {
  if (!userId && !last10) return null
  return queryOne<SessionRow>(
    `SELECT * FROM support_sessions
      WHERE channel = 'whatsapp' AND wa_provider = 'meta'
        AND (($1::uuid IS NOT NULL AND user_id = $1) OR ($2 <> '' AND right(regexp_replace(COALESCE(contact_phone, ''), '\\D', '', 'g'), 10) = $2))
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [userId, last10]
  ).catch(() => null)
}

/** Back to the list as an open chat. */
async function reopen(s: SessionRow): Promise<SessionRow> {
  if (s.status === 'open') return s
  await updateWaChat(s.id, { status: 'open' })
  return (await queryOne<SessionRow>(`SELECT * FROM support_sessions WHERE id = $1`, [s.id]).catch(() => null)) ?? { ...s, status: 'open' }
}

/** The contact's chat on the WhatsApp page: their open one, else their latest one reopened. */
async function pageSession(userId: string | null, last10: string): Promise<SessionRow | null> {
  if (!last10) return null
  const open = await openWhatsAppChat(last10, userId, true)
  if (open) return open
  const prev = await latestMetaSession(userId, last10)
  return prev ? reopen(prev) : null
}

/** The customer's chat on a store's own number, or a new one that staff answer (handler human). */
async function metaSession(p: { userId: string | null; last10: string; phone: string; name?: string | null }): Promise<{ session: SessionRow; created: boolean }> {
  const found = await pageSession(p.userId, p.last10)
  if (found) return { session: found, created: false }
  const session = await createSession({ userId: p.userId, channel: 'whatsapp', handler: 'human', contactPhone: p.phone, contactName: p.name?.slice(0, 120) || null, waAudience: 'customer', waProvider: 'meta' })
  return { session, created: true }
}

async function hasOrdersOrQuestions(userId: string | null, last10: string): Promise<boolean> {
  const r = await queryOne(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM orders WHERE $1::uuid IS NOT NULL AND user_id = $1)
        OR EXISTS (SELECT 1 FROM reply_contexts WHERE status = 'open' AND (($1::uuid IS NOT NULL AND user_id = $1) OR contact_phone = $2))`,
    [userId, last10 || null]
  ).catch(() => null)
  return !!r
}

export async function handleInboundWhatsApp(m: InboundWhatsApp): Promise<{ session: SessionRow; message: SupportMessage } | null> {
  // Webhook retries: the provider's message id is seen once.
  if (m.providerSid && (await queryOne(`SELECT 1 FROM support_messages WHERE provider_sid = $1 AND sender = 'customer' LIMIT 1`, [m.providerSid]))) return null
  const customerNumber = bare(m.from)
  const last10 = customerNumber.replace(/\D/g, '').slice(-10)
  const userId = await findUserByLast10(last10)

  logMessage({
    channel: 'whatsapp',
    direction: 'inbound',
    to: bare(m.to),
    from: customerNumber,
    body: m.text || (m.media.length ? `[${m.media.length} attachment(s)]` : ''),
    kind: 'inbound',
    status: 'received',
    providerSid: m.providerSid,
    provider: m.provider,
    userId,
  })

  // The store's own linked number is the WhatsApp page's alone: its chats stay there, and STOP is a message to staff,
  // not an opt-out of what the admin sends.
  const page = m.provider === 'meta'
  const cmd = m.text.trim().toUpperCase()
  // "Cancel" from someone with orders or an open question means their order, not our messages.
  const cancelIsStop = !page && cmd === 'CANCEL' && !(await hasOrdersOrQuestions(userId, last10))
  if (!page && !m.media.length && (STOP_CMDS.has(cmd) || START_CMDS.has(cmd) || cancelIsStop)) {
    const stop = STOP_CMDS.has(cmd) || cancelIsStop
    if (userId) {
      await query(
        stop
          ? 'UPDATE users SET marketing_opt_out = TRUE, marketing_opt_out_at = NOW() WHERE id = $1'
          : 'UPDATE users SET marketing_opt_out = FALSE, marketing_opt_out_at = NULL WHERE id = $1',
        [userId]
      )
    }
    const brand = await currentBrandNameAsync()
    const locale = await recipientLocale({ userId, phone: customerNumber })
    const t = await getTranslator(locale, 'messaging')
    await sendFreeTextWhatsApp({
      phone: customerNumber,
      body: t(stop ? 'optOut.unsubscribed' : 'optOut.resubscribed', { brand }),
      kind: 'optout',
      audience: m.audience,
      locale,
    })
    return null
  }

  // Replies go out from the number they last wrote to.
  const audience = m.audience ?? 'customer'
  let session = page ? await pageSession(userId, last10) : userId ? await openSessionFor(userId) : last10 ? await openContactSession(last10) : null
  const isNew = !session
  if (!session) {
    session = await createSession({
      userId,
      channel: 'whatsapp',
      // A store's own number: staff answer, the AI only suggests (lib/support/wa-ai).
      handler: page ? 'human' : undefined,
      contactPhone: customerNumber,
      contactName: m.profileName?.slice(0, 120) || null,
      waAudience: audience,
      waProvider: page ? 'meta' : null,
    })
    if (userId) logActivity({ userId, kind: 'support_session_started', referenceId: session.id, referenceType: 'support_sessions', summary: 'Started a support chat on WhatsApp' }).catch(() => {})
  } else {
    const set: Record<string, unknown> = {}
    if (!session.contact_phone) set.contact_phone = customerNumber
    if ((session.wa_audience ?? 'customer') !== audience) set.wa_audience = audience
    if (Object.keys(set).length) session = (await updateSession(session.id, set)) ?? session
  }

  const download: Download = !m.media.length ? async () => { throw new Error('no media') } : m.provider === 'meta' ? await metaDownloader() : (ref => getWhatsAppProvider(audience).then(p => p.downloadMedia(ref)))
  const { attachments, note } = await storeInboundMedia({ session, items: m.media, sid: m.providerSid, userId, download })
  const text = withNote(m.text, note)

  const settled = await settleCustomerLang(session, text)
  session = settled.session
  const lang = settled.lang

  const message = await postMessage({
    session,
    sender: 'customer',
    text,
    channel: 'whatsapp',
    attachments,
    lang,
    provider: m.provider,
    providerSid: m.providerSid,
    clientId: m.providerSid ? `wa:${m.providerSid}` : null,
    status: 'delivered',
    inbound: true,
    replyToId: await quotedId(session.id, m.replyToSid),
    payloads: await resolveCatalogPayloads(m.payloads),
  })
  // A customer message brings an archived chat back to the list.
  if (m.provider === 'meta' && session.archived_at) await updateWaChat(session.id, { archived: false }).catch(() => {})
  if (userId) logActivity({ userId, kind: 'support_message', referenceId: session.id, referenceType: 'support_sessions', summary: 'Customer message via WhatsApp', metadata: { channel: 'whatsapp', new: isNew } }).catch(() => {})
  return { session, message }
}

/** A message the business sent from the WhatsApp Business app on a coexistence number (smb_message_echoes): it joins
 *  the customer's chat as staff-from-phone. Idempotent on the message id; never opens the customer's 24 h window. */
export async function handleWhatsAppEcho(e: { providerSid: string; to: string; text: string; media: InboundMedia[]; timestamp?: string | number | null; replyToSid?: string | null; payloads?: SupportPayload[] }): Promise<SupportMessage | null> {
  if (await queryOne(`SELECT 1 FROM support_messages WHERE provider_sid = $1 LIMIT 1`, [e.providerSid])) return null
  const digits = digitsOf(e.to)
  const last10 = digits.slice(-10)
  if (!last10) return null
  const userId = await findUserByLast10(last10)
  const { session } = await metaSession({ userId, last10, phone: `+${digits}` })
  const { attachments, note } = await storeInboundMedia({ session, items: e.media, sid: e.providerSid, userId, download: e.media.length ? await metaDownloader() : async () => { throw new Error('no media') } })
  const secs = Number(e.timestamp)
  const at = Number.isFinite(secs) && secs > 0 ? new Date(secs * 1000).toISOString() : null
  // The owner answered on the phone, so what the customer wrote before it has been seen.
  await query(
    `UPDATE support_messages SET read_at = now() WHERE session_id = $1 AND sender = 'customer' AND read_at IS NULL AND created_at <= COALESCE($2::timestamptz, now())`,
    [session.id, at]
  ).catch(() => {})
  return postMessage({
    session,
    sender: 'admin',
    adminId: null,
    text: withNote(e.text, note),
    channel: 'whatsapp',
    attachments,
    origin: 'phone',
    inbound: true,
    status: 'sent',
    provider: 'meta',
    providerSid: e.providerSid,
    clientId: `wa:${e.providerSid}`,
    createdAt: at,
    replyToId: await quotedId(session.id, e.replyToSid),
    payloads: e.payloads,
  })
}

const DAY_MS = 24 * 3600_000

/** Chats Meta sends after coexistence onboarding (field history): a chat per customer, messages stored quietly
 *  (no realtime events, no delivery, no unread bump) with their original times. Old chats are filed as closed. */
export async function importWhatsAppHistory(chunks: CloudHistoryChunk[], sender: { sender: string; tenantId: string; audience: SenderAudience }): Promise<void> {
  const business = digitsOf(sender.sender)
  for (const chunk of chunks ?? []) {
    for (const thread of chunk.threads ?? []) {
      const customer = digitsOf(thread.id || '')
      const msgs = [...(thread.messages ?? [])].sort((a, b) => Number(a.timestamp) - Number(b.timestamp))
      if (customer.length < 6 || !msgs.length) continue
      const last10 = customer.slice(-10)
      const userId = await findUserByLast10(last10)
      const contact = await queryOne<{ name: string | null; profile_name: string | null }>(`SELECT name, profile_name FROM wa_contacts WHERE phone = $1`, [`+${customer}`]).catch(() => null)
      const { session, created } = await metaSession({ userId, last10, phone: `+${customer}`, name: contact?.name || contact?.profile_name })
      let newest = 0
      let newestCustomer = 0
      for (const m of msgs) {
        if (!m.id || (await queryOne(`SELECT 1 FROM support_messages WHERE provider_sid = $1 LIMIT 1`, [m.id]))) continue
        const at = Number(m.timestamp) * 1000
        if (!Number.isFinite(at) || at <= 0) continue
        const fromCustomer = digitsOf(m.from || '') !== business
        const read = m.history_context?.status?.toUpperCase() === 'READ'
        await postMessage({
          session,
          sender: fromCustomer ? 'customer' : 'admin',
          adminId: null,
          text: cloudHistoryText(m),
          channel: 'whatsapp',
          origin: 'history',
          inbound: true,
          quiet: true,
          provider: 'meta',
          providerSid: m.id,
          clientId: `wa:${m.id}`,
          status: !fromCustomer && read ? 'read' : 'delivered',
          createdAt: new Date(at).toISOString(),
        })
        newest = Math.max(newest, at)
        if (fromCustomer) newestCustomer = Math.max(newestCustomer, at)
      }
      if (!newest) continue
      // Old chats are not unread work for the team.
      await query(`UPDATE support_messages SET read_at = created_at WHERE session_id = $1 AND origin = 'history' AND sender = 'customer' AND read_at IS NULL`, [session.id])
      await query(`UPDATE support_sessions SET last_message_at = ${created ? '$2::timestamptz' : 'GREATEST(last_message_at, $2::timestamptz)'} WHERE id = $1`, [session.id, new Date(newest).toISOString()])
      if (newestCustomer + DAY_MS > Date.now()) {
        await query(`UPDATE support_sessions SET wa_window_expires_at = GREATEST(COALESCE(wa_window_expires_at, '-infinity'::timestamptz), $2::timestamptz) WHERE id = $1`, [session.id, new Date(newestCustomer + DAY_MS).toISOString()])
      }
      if (created && Date.now() - newest > 7 * DAY_MS) await closeSession(session.id)
    }
    if (chunk.metadata?.progress === 100) await updateSenderMeta(sender.tenantId, 'whatsapp', sender.audience, { sync_history: 'done' }).catch(() => {})
  }
}
