import { cloudMedia, cloudTemplate, cloudText, isMetaTemplateRef, parseMetaTemplateRef } from '@jeffi/api-contracts'
import { withReplyContext, cloudReaction } from './reply-context'
import { downloadMedia, markMessageRead, MetaGraphError, sendCloudMessage, uploadMedia } from '@/lib/messaging/meta-graph'
import { oggOpusChannels, webmOpusToOgg } from '@/lib/messaging/ogg-opus'
import type { TenantSender } from '@/lib/messaging/tenant-senders'
import type { WhatsAppProvider } from './types'
import { resilientFetch } from '@jeffi/resilience'

// Meta WhatsApp Cloud API direct: a store's own connected number (tenant_messaging_senders provider 'meta': config
// access_token, phone_number_id, waba_id) or the platform's own (META_WHATSAPP_PHONE_NUMBER_ID / META_WHATSAPP_TOKEN).
// Meta bills the number's WABA, so sends through here are not debited from the wallet (lib/shared/whatsapp.ts).

export type SenderOverride = Pick<TenantSender, 'sender' | 'config'>

const MB = 1024 * 1024
export type MetaMediaKind = 'image' | 'video' | 'audio' | 'document' | 'sticker'
export interface MetaMediaPlan { kind: MetaMediaKind; mime: string; convertToJpeg: boolean; asDocument: boolean }

const VIDEO = ['video/mp4', 'video/3gpp']
const AUDIO = ['audio/aac', 'audio/amr', 'audio/mpeg', 'audio/mp4', 'audio/ogg']

/** What WhatsApp accepts for a mime + size: image jpeg/png ≤5 MB (other images → JPEG), video mp4/3gpp ≤16 MB, audio aac/amr/mpeg/mp4/ogg ≤16 MB,
 *  a sticker only for webp ≤500 KB when asked, everything else (and what is too big or unsupported) a document ≤100 MB. Mirrored in messaging-service providers/meta.ts. */
export function metaMediaPlan(rawMime: string, size: number, opts: { sticker?: boolean } = {}): MetaMediaPlan {
  const mime = (rawMime || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream'
  if (opts.sticker && mime === 'image/webp' && size <= 500 * 1024) return { kind: 'sticker', mime, convertToJpeg: false, asDocument: false }
  if (mime.startsWith('image/') && mime !== 'image/svg+xml') {
    const ok = mime === 'image/jpeg' || mime === 'image/png'
    return { kind: 'image', mime: ok ? mime : 'image/jpeg', convertToJpeg: !ok || size > 5 * MB, asDocument: false }
  }
  if (VIDEO.includes(mime) && size <= 16 * MB) return { kind: 'video', mime, convertToJpeg: false, asDocument: false }
  if (AUDIO.includes(mime) && size <= 16 * MB) return { kind: 'audio', mime, convertToJpeg: false, asDocument: false }
  if (size > 100 * MB) throw new MetaGraphError('WhatsApp documents are limited to 100 MB', 413)
  return { kind: 'document', mime, convertToJpeg: false, asDocument: true }
}

/** Any image sharp reads → a JPEG under 5 MB (flattened on white), recompressed and shrunk until it fits. */
export async function toJpeg(bytes: Buffer): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  for (const [quality, side] of [[85, 4096], [70, 2560], [55, 1600], [40, 1024]] as const) {
    const out = await sharp(bytes, { animated: false }).rotate().flatten({ background: '#ffffff' }).resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true }).jpeg({ quality }).toBuffer()
    if (out.length <= 5 * MB) return out
  }
  throw new MetaGraphError('The image is too large for WhatsApp', 413)
}

const CAPTIONED = new Set<MetaMediaKind>(['image', 'video', 'document'])

async function mediaBytes(media: { url: string; s3?: { bucket: string; key: string } }): Promise<Buffer> {
  if (media.s3) {
    const { getStorageDriver } = await import('@/lib/vault/storage')
    const driver = getStorageDriver()
    if (driver.bucket === media.s3.bucket) return driver.get(media.s3.key)
  }
  const res = await resilientFetch('media-fetch', media.url, { redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(60_000) }, { timeoutMs: 0 })
  if (!res.ok) throw new MetaGraphError(`Fetching the media returned HTTP ${res.status}`, 422)
  if (Number(res.headers.get('content-length') ?? 0) > 100 * MB) throw new MetaGraphError('WhatsApp documents are limited to 100 MB', 413)
  return Buffer.from(await res.arrayBuffer())
}

/** A store's own token rejected by Meta (190) marks its link for reconnecting; the error still propagates. */
async function watch<T>(p: Promise<T>, own: boolean): Promise<T> {
  try {
    return await p
  } catch (e) {
    if (own) await import('@/lib/messaging/meta-token').then(m => m.reportMetaAuthError(e)).catch(() => {})
    throw e
  }
}

/** A recorded voice note as mono OGG/Opus (what WhatsApp shows as a voice note), or null: webm is remuxed, ogg checked; stereo or anything else stays a plain file. */
function voiceOgg(rawMime: string, bytes: Buffer): Buffer | null {
  const mime = (rawMime || '').split(';')[0].trim().toLowerCase()
  if (mime === 'audio/webm') {
    const out = webmOpusToOgg(bytes)
    return out && out.channels === 1 ? out.bytes : null
  }
  if (mime === 'audio/ogg') return oggOpusChannels(bytes) === 1 ? bytes : null
  return null
}

function build(get: () => { token: string; phoneId: string; from: string }, own = false): WhatsAppProvider {
  const need = () => {
    const c = get()
    if (!c.token || !c.phoneId) throw new Error('Meta WhatsApp is not configured (access token / phone number id)')
    return c
  }
  return {
    get configured() {
      const c = get()
      return !!(c.token && c.phoneId)
    },
    name: 'meta',
    get from() {
      return get().from
    },
    async sendTemplate(toE164, templateRef, vars) {
      if (!isMetaTemplateRef(templateRef)) throw new Error(`not a Meta template ref: ${templateRef}`)
      const c = need()
      return watch(sendCloudMessage(c.phoneId, c.token, cloudTemplate(toE164, parseMetaTemplateRef(templateRef), vars)), own)
    },
    async sendText(toE164, body, opts) {
      const c = need()
      return watch(sendCloudMessage(c.phoneId, c.token, withReplyContext(cloudText(toE164, body), opts?.replyTo)), own)
    },
    async sendReaction(toE164, providerMessageId, emoji) {
      const c = need()
      await watch(sendCloudMessage(c.phoneId, c.token, cloudReaction(toE164, providerMessageId, emoji)), own)
    },
    // One media message per call (several attachments are several calls, the text first). Audio and stickers take no caption.
    async sendMedia(toE164, media, opts) {
      const c = need()
      let bytes = await mediaBytes(media)
      let plan = metaMediaPlan(media.mime, bytes.length, { sticker: media.sticker })
      let voiceNote = false
      let voiceName: string | undefined
      if (media.voice) {
        const voiced = voiceOgg(media.mime, bytes)
        if (voiced) {
          bytes = voiced
          plan = metaMediaPlan('audio/ogg', bytes.length)
          voiceNote = plan.kind === 'audio'
          voiceName = (media.filename || 'voice').replace(/\.[a-z0-9]+$/i, '') + '.ogg'
        }
      }
      if (plan.convertToJpeg) bytes = await toJpeg(bytes)
      const filename = voiceName || media.filename || media.s3?.key.split('/').pop() || (plan.kind === 'document' ? 'document' : 'file')
      const id = await watch(uploadMedia(c.phoneId, c.token, bytes, plan.mime, filename), own)
      if (plan.kind === 'sticker') return sendCloudMessage(c.phoneId, c.token, withReplyContext({ messaging_product: 'whatsapp', recipient_type: 'individual', to: toE164.replace(/^\+/, ''), type: 'sticker', sticker: { id } }, opts?.replyTo))
      const kind = plan.kind as 'image' | 'video' | 'audio' | 'document'
      return sendCloudMessage(c.phoneId, c.token, withReplyContext(cloudMedia(toE164, kind, { id }, { caption: CAPTIONED.has(plan.kind) ? media.caption : undefined, filename: kind === 'document' ? filename : undefined, voice: voiceNote }), opts?.replyTo))
    },
    async sendRaw(toE164, message, opts) {
      const c = need()
      return watch(sendCloudMessage(c.phoneId, c.token, withReplyContext({ messaging_product: 'whatsapp', recipient_type: 'individual', to: toE164.replace(/^\+/, ''), ...message }, opts?.replyTo)), own)
    },
    async markRead(providerMessageId, opts) {
      const c = get()
      if (!c.token || !c.phoneId || !providerMessageId.startsWith('wamid.')) return
      await markMessageRead(c.phoneId, c.token, providerMessageId, { typing: opts?.typing }).catch(() => {})
    },
    async downloadMedia(mediaId) {
      const c = need()
      const { bytes, mime } = await watch(downloadMedia(mediaId, c.token), own)
      return { bytes, mime }
    },
  }
}

/** A store's own connected number. */
export function metaWhatsAppProviderFor(sender: SenderOverride): WhatsAppProvider {
  return build(() => ({ token: sender.config.access_token || '', phoneId: sender.config.phone_number_id || '', from: sender.sender }), true)
}

/** The platform's own number (provider policy 'meta'); env is read per call. */
export const metaWhatsAppProvider: WhatsAppProvider = build(() => ({
  token: process.env.META_WHATSAPP_TOKEN || '',
  phoneId: process.env.META_WHATSAPP_PHONE_NUMBER_ID || '',
  from: process.env.META_WHATSAPP_FROM || '',
}))
