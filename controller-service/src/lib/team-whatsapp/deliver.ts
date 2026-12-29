import 'server-only'
import { randomUUID } from 'node:crypto'
import { cloudMediaKind } from '@jeffi/api-contracts'
import { getTenantSender, PLATFORM_TENANT_ID } from '@/lib/messaging/tenant-senders'
import { sendSupportReplyWhatsApp, sendWhatsAppDirect } from '@/lib/shared/whatsapp'
import { sendByTemplate } from '@/lib/shared/send-by-template'
import { getImportFile, presignObjectGet, putObjectBuffer } from '@/lib/shared/s3'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { outreachPool } from '@controller/lib/outreach/db'
import { captureMode } from '@controller/lib/outreach/whatsapp'
import { isSuppressed } from '@controller/lib/outreach/suppress'
import { blockOf, getConversationRow, hasTeamNumber, insertMessage, settleMessage, windowOpen } from './store'
import type { TeamWaBlock, TeamWaMessage } from './types'

// Sends from the Team WhatsApp number. Inside WhatsApp's 24-hour window: free text and media; outside it: the approved
// support/reply template, text only. Outside production (captureMode) a send is stored as 'captured' and nothing
// leaves. Notes stay internal. Every message is stored first, then settled with what the provider said.

export type SendRefusal = Exclude<TeamWaBlock, null> | 'window_closed' | 'not_found'
export type SendResult = { ok: true; message: TeamWaMessage } | { ok: false; code: SendRefusal }

export interface Author {
  id: string
  name: string
}

export const REPLY_TEMPLATE = 'support/reply'
/** Outbound files are kept here (canonical key); their ref is `s3:<key>`. */
const S3_REF = 's3:'
/** Under the 10 MB body limit the middleware keeps for this path. */
export const MEDIA_MAX_BYTES = 9 * 1024 * 1024
const SENDABLE = /^(image\/(jpeg|png|webp)|video\/(mp4|3gpp)|audio\/(aac|mp4|mpeg|amr|ogg)|application\/(pdf|msword|vnd\.[\w.-]+)|text\/plain)$/

/** A file type WhatsApp takes. */
export const sendableMime = (mime: string) => SENDABLE.test(mime.split(';')[0].trim().toLowerCase())

async function providerName(): Promise<string> {
  try {
    return (await getTenantSender(PLATFORM_TENANT_ID, 'whatsapp', 'team'))?.provider ?? 'whatsapp'
  } catch {
    return 'whatsapp'
  }
}

/** The chat row and why sending to it is refused, if it is. */
async function sendable(conversationId: string): Promise<{ row: Record<string, any> } | { code: SendRefusal }> {
  const [row, hasNumber] = await Promise.all([getConversationRow(conversationId), hasTeamNumber()])
  if (!row) return { code: 'not_found' }
  const block = blockOf(row, hasNumber) ?? ((await isSuppressed(row.phone)) ? 'suppressed' : null)
  return block ? { code: block } : { row }
}

/** A team send is also the lead's outreach message, so the AI and workflows know what the team said once it is handed back. */
async function toOutreach(row: Record<string, any>, m: TeamWaMessage | null, providerMessageId: string | null = null): Promise<TeamWaMessage | null> {
  if (!m || !row.contact_id || m.status === 'failed') return m
  try {
    const r = await outreachPool().query(
      `INSERT INTO outreach_messages (contact_id, direction, template_slug, body, provider_message_id, status) VALUES ($1, 'out', $2, $3, $4, $5) RETURNING id`,
      [row.contact_id, m.templateSlug, m.body || (m.media ? `[${m.media.name || m.media.kind}]` : null), providerMessageId, m.status]
    )
    await outreachPool().query(`UPDATE team_wa_messages SET outreach_message_id = $2 WHERE id = $1 AND outreach_message_id IS NULL`, [m.id, r.rows[0].id])
  } catch (e) {
    console.error('[team-whatsapp] outreach copy not stored', (e as Error)?.message)
  }
  return m
}

export async function addNote(conversationId: string, author: Author, body: string): Promise<TeamWaMessage | null> {
  return insertMessage({ conversationId, direction: 'out', kind: 'note', body, authorId: author.id, authorName: author.name })
}

export async function sendText(conversationId: string, author: Author, body: string): Promise<SendResult> {
  const s = await sendable(conversationId)
  if ('code' in s) return { ok: false, code: s.code }
  const inWindow = windowOpen(s.row)
  const queued = await insertMessage({
    conversationId,
    direction: 'out',
    kind: inWindow ? 'text' : 'template',
    templateSlug: inWindow ? null : REPLY_TEMPLATE,
    body,
    status: 'queued',
    authorId: author.id,
    authorName: author.name,
  })
  if (!queued) throw new Error('team whatsapp message not stored')
  if (captureMode()) return { ok: true, message: (await toOutreach(s.row, await settleMessage(queued.id, { status: 'captured', provider: 'capture' }))) ?? queued }

  const provider = await providerName()
  try {
    if (inWindow) {
      const sid = await sendWhatsAppDirect({ phone: s.row.phone, text: body, kind: 'team_whatsapp_reply', audience: 'team' })
      const settled = sid
        ? await settleMessage(queued.id, { status: 'sent', provider, providerMessageId: sid })
        : await settleMessage(queued.id, { status: 'failed', provider, error: 'send_failed' })
      return { ok: true, message: (await toOutreach(s.row, settled, sid)) ?? queued }
    }
    const sent = await sendSupportReplyWhatsApp({ phone: s.row.phone, message: body.slice(0, 1000), audience: 'team' })
    const settled = await settleMessage(queued.id, sent ? { status: 'sent', provider: 'whatsapp-template' } : { status: 'failed', provider: 'whatsapp-template', error: 'template_failed' })
    return { ok: true, message: (await toOutreach(s.row, settled)) ?? queued }
  } catch (e) {
    const error = ((e as Error)?.message || 'send_failed').slice(0, 300)
    return { ok: true, message: (await settleMessage(queued.id, { status: 'failed', provider, error })) ?? queued }
  }
}

export interface TemplateSend {
  slug: string
  variables: Record<string, string>
  /** The text with its variables in, as the thread shows it. */
  text: string
}

/** An approved template from Support: how to write first, or again after the 24-hour window. */
export async function sendTemplate(conversationId: string, author: Author, t: TemplateSend): Promise<SendResult> {
  const s = await sendable(conversationId)
  if ('code' in s) return { ok: false, code: s.code }
  const queued = await insertMessage({
    conversationId,
    direction: 'out',
    kind: 'template',
    templateSlug: t.slug,
    body: t.text,
    status: 'queued',
    authorId: author.id,
    authorName: author.name,
  })
  if (!queued) throw new Error('team whatsapp message not stored')
  if (captureMode()) return { ok: true, message: (await toOutreach(s.row, await settleMessage(queued.id, { status: 'captured', provider: 'capture' }))) ?? queued }
  try {
    const r = await sendByTemplate({ channel: 'whatsapp', slug: t.slug, to: s.row.phone, variables: t.variables, audience: 'team' })
    const sent = r.status !== 'failed' && r.status !== 'skipped'
    const settled = await settleMessage(
      queued.id,
      sent
        ? { status: 'sent', provider: 'whatsapp-template', providerMessageId: r.providerSid ?? null }
        : { status: 'failed', provider: 'whatsapp-template', error: (r.code || r.error || 'template_failed').slice(0, 300) }
    )
    return { ok: true, message: (await toOutreach(s.row, settled, sent ? (r.providerSid ?? null) : null)) ?? queued }
  } catch (e) {
    const error = ((e as Error)?.message || 'send_failed').slice(0, 300)
    return { ok: true, message: (await settleMessage(queued.id, { status: 'failed', provider: 'whatsapp-template', error })) ?? queued }
  }
}

export interface OutboundFile {
  bytes: Buffer
  mime: string
  name: string | null
}

const safeName = (name: string | null) => (name || 'file').replace(/[^\w.\-]+/g, '_').slice(-80)

/** A file inside the window: stored in our bucket, then sent through a short-lived link. */
export async function sendMedia(conversationId: string, author: Author, file: OutboundFile, caption?: string | null): Promise<SendResult> {
  const s = await sendable(conversationId)
  if ('code' in s) return { ok: false, code: s.code }
  if (!windowOpen(s.row)) return { ok: false, code: 'window_closed' }
  const kind = cloudMediaKind(file.mime)
  const key = await putObjectBuffer(`team-whatsapp/${conversationId}/${randomUUID()}-${safeName(file.name)}`, file.bytes, file.mime)
  const text = caption?.trim() || null
  const queued = await insertMessage({
    conversationId,
    direction: 'out',
    kind: 'media',
    body: text,
    media: { kind, mime: file.mime, name: file.name, size: file.bytes.length, ref: `${S3_REF}${key}` },
    status: 'queued',
    authorId: author.id,
    authorName: author.name,
  })
  if (!queued) throw new Error('team whatsapp message not stored')
  if (captureMode()) return { ok: true, message: (await toOutreach(s.row, await settleMessage(queued.id, { status: 'captured', provider: 'capture' }))) ?? queued }

  const provider = await providerName()
  try {
    const url = await presignObjectGet(key, 15 * 60)
    const sid = await sendWhatsAppDirect({
      phone: s.row.phone,
      kind: 'team_whatsapp_media',
      audience: 'team',
      media: { kind, mime: file.mime, filename: file.name ?? undefined, caption: text ?? undefined, url },
    })
    const settled = sid
      ? await settleMessage(queued.id, { status: 'sent', provider, providerMessageId: sid })
      : await settleMessage(queued.id, { status: 'failed', provider, error: 'send_failed' })
    return { ok: true, message: (await toOutreach(s.row, settled, sid)) ?? queued }
  } catch (e) {
    const error = ((e as Error)?.message || 'send_failed').slice(0, 300)
    return { ok: true, message: (await settleMessage(queued.id, { status: 'failed', provider, error })) ?? queued }
  }
}

// A workflow's media went out as a public https link (the node's URL): read again from there.
const URL_REF = 'url:'
const DRIVE_REF = 'drive:'
const LINK_MAX_BYTES = 16 * 1024 * 1024

async function linkBytes(url: string, mime?: string | null): Promise<{ bytes: Buffer; mime: string }> {
  if (!/^https:\/\//i.test(url)) throw new Error('not https')
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'follow' })
  if (!res.ok) throw new Error(`http ${res.status}`)
  if (Number(res.headers.get('content-length') ?? 0) > LINK_MAX_BYTES) throw new Error('too large')
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length > LINK_MAX_BYTES) throw new Error('too large')
  const type = res.headers.get('content-type')?.split(';')[0].trim()
  return { bytes, mime: mime || type || 'application/octet-stream' }
}

/** The bytes of a message's file: ours from the bucket, a workflow's from its link, theirs from the provider through the team sender. */
export async function mediaBytes(media: { ref?: string; mime?: string | null }): Promise<{ bytes: Buffer; mime: string }> {
  const ref = media.ref ?? ''
  if (!ref) throw new Error('no media')
  if (ref.startsWith(S3_REF)) return { bytes: await getImportFile(ref.slice(S3_REF.length)), mime: media.mime || 'application/octet-stream' }
  if (ref.startsWith(URL_REF)) return linkBytes(ref.slice(URL_REF.length), media.mime)
  // A file a lead sent another number, kept in the Drive (outreach/reply-files.ts).
  if (ref.startsWith(DRIVE_REF)) {
    const { getFileRow, readFileBytes } = await import('@/lib/drive/files')
    const f = await getFileRow(ref.slice(DRIVE_REF.length))
    if (!f) throw new Error('no media')
    return { bytes: await readFileBytes(f), mime: f.mime_type }
  }
  const got = await (await getWhatsAppProvider('team')).downloadMedia(ref)
  const mime = [media.mime, got.mime].find(m => m && m !== 'application/octet-stream') || 'application/octet-stream'
  return { bytes: got.bytes, mime }
}
