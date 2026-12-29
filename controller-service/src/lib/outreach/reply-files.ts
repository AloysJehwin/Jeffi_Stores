import 'server-only'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { getFileRow, readFileBytes, storeFile, type DriveFileRow } from '@/lib/drive/files'
import { ensureSystemFolder } from '@/lib/drive/folders'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { bumpUsage } from '@/lib/vault/files'
import { getStorageDriver } from '@/lib/vault/storage'
import { notKept, type InboundMediaRef, type ReplyMedia, type ReplyMediaKind } from './reply-media'

// The files a contact sent on WhatsApp, kept in the platform's Drive under Outreach/<contact>. The folders are private:
// in the Drive only platform admins see them (the flagship's staff share that Drive), and the outreach team gets a file
// by its id from /api/admin/ecom/outreach/contacts/<id>/media/<file>. Only a copy placed on their site is public
// (site-picture.ts). A file that cannot be kept never stops the message.

// WhatsApp's own limits per kind; the Drive's cap (and the provider's download cap) still apply.
const MB = 1024 * 1024
const MAX_BYTES: Record<ReplyMediaKind, number> = { image: 5 * MB, sticker: MB, video: 16 * MB, audio: 16 * MB, voice: 16 * MB, document: 100 * MB }
const MAX_FILES = 10
const DOWNLOAD_MS = 12_000

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov',
  'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv',
}
const PREFIX: Record<ReplyMediaKind, string> = { image: 'photo', sticker: 'sticker', video: 'video', audio: 'audio', voice: 'voice', document: 'file' }

/** A kept sticker: Drive files it as a webp picture; the name it was kept under tells (fileName). */
export const isKeptSticker = (f: Pick<DriveFileRow, 'name' | 'mime_type'>) => f.mime_type === 'image/webp' && f.name.startsWith(`${PREFIX.sticker}-`)

export type WaNumber = 'customer' | 'ecom' | 'team'
type Contact = { id: string; business_name?: string | null; owner_name?: string | null }

export const mediaUrl = (contactId: string, fileId: string) => `/api/admin/ecom/outreach/contacts/${contactId}/media/${fileId}`
const folderKey = (contactId: string) => `outreach:${contactId}`
const bareMime = (m: string | null | undefined) => (m || '').split(';')[0].trim().toLowerCase()

/** Outreach/<business>: where a contact's files live. */
async function contactFolder(c: Contact): Promise<string> {
  const root = await ensureSystemFolder('outreach', 'Outreach', { visibility: 'private' })
  const name = [c.business_name, c.owner_name].map(s => s?.trim()).find(Boolean) || `Contact ${c.id.slice(0, 8)}`
  return ensureSystemFolder(folderKey(c.id), name, { parentId: root, visibility: 'private' })
}

function fileName(r: InboundMediaRef, sid: string | null, i: number, mime: string): string {
  // A sticker always gets our name: it is how one is known later (isKeptSticker).
  if (r.name && r.kind !== 'sticker') return r.name
  const tail = (sid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(-8) || Date.now().toString(36)
  const ext = MIME_EXT[mime]
  return `${PREFIX[r.kind]}-${tail}${i ? `-${i + 1}` : ''}${ext ? `.${ext}` : ''}`
}

const timeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('download timed out')), ms).unref?.())])

const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 120)

/** Downloads each file with the number's provider and keeps it under the contact. Never throws: a failure is a file not kept. */
export async function keepReplyMedia(contact: Contact, refs: InboundMediaRef[], opts: { number: WaNumber; providerMessageId: string | null }): Promise<ReplyMedia[]> {
  const items = refs.slice(0, MAX_FILES)
  if (!items.length) return []
  let folderId: string
  let provider: Awaited<ReturnType<typeof getWhatsAppProvider>>
  try {
    ;[folderId, provider] = await Promise.all([contactFolder(contact), getWhatsAppProvider(opts.number)])
  } catch (e) {
    console.error('[outreach] reply media: no folder or provider', short(e))
    return items.map(r => notKept(r, 'storage unavailable'))
  }
  return Promise.all(
    items.map(async (r, i): Promise<ReplyMedia> => {
      try {
        const got = await timeout(provider.downloadMedia(r.ref), DOWNLOAD_MS)
        if (got.bytes.length > MAX_BYTES[r.kind]) return notKept(r, 'too large')
        const mime = [r.mime, got.mime].map(bareMime).find(m => m && m !== 'application/octet-stream') || 'application/octet-stream'
        const f = await storeFile({ bytes: got.bytes, name: fileName(r, opts.providerMessageId, i, mime), mime, folderId, source: 'whatsapp', maxBytes: MAX_BYTES[r.kind] })
        return { kind: r.kind, mime: f.mime_type, url: mediaUrl(contact.id, f.id), name: f.name, ...(r.caption ? { caption: r.caption } : {}), size: Number(f.size_bytes), kept: true, fileId: f.id }
      } catch (e) {
        console.error('[outreach] reply media not kept', r.kind, short(e))
        return notKept(r, short(e))
      }
    })
  )
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/** A file this contact sent, by its id or its media link (the last id in it); null when it is not theirs. */
export async function keptFile(contactId: string, idOrUrl: string): Promise<DriveFileRow | null> {
  const id = (String(idOrUrl).match(UUID) ?? []).pop()
  if (!id) return null
  const f = await getFileRow(id)
  if (!f?.folder_id) return null
  const folder = await queryOne<{ system_key: string | null }>(`SELECT system_key FROM drive_folders WHERE id = $1`, [f.folder_id])
  return folder?.system_key === folderKey(contactId) ? f : null
}

/** The contact's kept files, newest first; `kind` narrows to the Drive's kind (image, video, audio, pdf, …). */
export async function keptFiles(contactId: string, opts: { kind?: string; limit?: number } = {}): Promise<DriveFileRow[]> {
  return queryMany<DriveFileRow>(
    `SELECT f.* FROM drive_files f JOIN drive_folders d ON d.id = f.folder_id
      WHERE d.system_key = $1 AND f.deleted_at IS NULL AND ($2::text IS NULL OR f.kind = $2) ORDER BY f.created_at DESC LIMIT $3`,
    [folderKey(contactId), opts.kind ?? null, Math.min(opts.limit ?? 20, 100)]
  )
}

export const keptBytes = (f: DriveFileRow) => readFileBytes(f)

/** Erasing a contact: every file kept from them (trashed ones too) and their folder. `ids`: files kept meanwhile. How many files went. */
export async function eraseKeptFiles(contactId: string, ids: string[] = []): Promise<number> {
  const driver = getStorageDriver()
  const rows = await withTransaction(async db => {
    // The folder is held: a file still being stored waits, then finds no folder and removes itself (storeFile).
    const folder = (await db.query<{ id: string }>(`SELECT id FROM drive_folders WHERE system_key = $1 FOR UPDATE`, [folderKey(contactId)])).rows[0]
    if (!folder && !ids.length) return []
    const files = (await db.query<DriveFileRow>(`DELETE FROM drive_files WHERE folder_id = $1 OR id = ANY($2::uuid[]) RETURNING *`, [folder?.id ?? null, ids])).rows
    if (folder) await db.query(`DELETE FROM drive_folders WHERE id = $1`, [folder.id])
    // Before the commit: when the storage fails, the rows stay and the clean-up tries again.
    await Promise.all(files.flatMap(f => [f.storage_key, f.thumbnail_key]).map(k => k && driver.delete(k)))
    return files
  })
  // A trashed file still counts until it is purged (drive purgeTrash).
  if (rows.length) await bumpUsage(-rows.reduce((n, f) => n + Number(f.size_bytes), 0), -rows.length)
  return rows.length
}

/** What is left of contacts already erased, because their files could not be removed then. How many files went. */
export async function eraseLeftFiles(): Promise<number> {
  const left = await queryMany<{ contact_id: string }>(
    `SELECT substring(d.system_key from 10) AS contact_id FROM drive_folders d
      WHERE d.system_key LIKE 'outreach:%' AND NOT EXISTS (SELECT 1 FROM outreach_contacts c WHERE c.id::text = substring(d.system_key from 10)) LIMIT 20`
  )
  let gone = 0
  for (const { contact_id } of left) gone += await eraseKeptFiles(contact_id)
  return gone
}
