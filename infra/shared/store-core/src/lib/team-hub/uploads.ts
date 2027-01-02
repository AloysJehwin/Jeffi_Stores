import { randomUUID } from 'crypto'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type AttachmentInput, type AttachmentKind, type TeamAttachment } from './types'

// Team hub uploads. The bucket is world-readable, so only the key is stored and readers get short-lived signed links.

export const MAX_ATTACHMENTS = 10
const MB = 1024 * 1024

interface UploadType {
  ext: string
  kind: AttachmentKind
  max: number
}

const img = (ext: string): UploadType => ({ ext, kind: 'image', max: 10 * MB })
const vid = (ext: string): UploadType => ({ ext, kind: 'video', max: 20 * MB })
const aud = (ext: string): UploadType => ({ ext, kind: 'audio', max: 20 * MB })
const doc = (ext: string): UploadType => ({ ext, kind: 'file', max: 20 * MB })

export const UPLOAD_TYPES: Record<string, UploadType> = {
  'image/png': img('png'),
  'image/jpeg': img('jpg'),
  'image/webp': img('webp'),
  'image/gif': img('gif'),
  'video/mp4': vid('mp4'),
  'video/webm': vid('webm'),
  'video/quicktime': vid('mov'),
  'audio/mpeg': aud('mp3'),
  'audio/mp4': aud('m4a'),
  'audio/x-m4a': aud('m4a'),
  'audio/aac': aud('aac'),
  'audio/ogg': aud('ogg'),
  'audio/webm': aud('weba'),
  'audio/wav': aud('wav'),
  'application/pdf': doc('pdf'),
  'application/msword': doc('doc'),
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': doc('docx'),
  'application/vnd.ms-excel': doc('xls'),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': doc('xlsx'),
  'application/vnd.ms-powerpoint': doc('ppt'),
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': doc('pptx'),
  'text/csv': doc('csv'),
  'text/plain': doc('txt'),
}

const ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'application/csv': 'text/csv',
}

// Used when the browser sends no type (or a generic one): the file extension decides.
const EXT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/x-m4a',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv',
  txt: 'text/plain',
}

const KEY_EXTS = [...new Set(Object.values(UPLOAD_TYPES).map(t => t.ext))]

/** `audio/webm;codecs=opus` -> `audio/webm`; an empty or generic type comes from the file name. */
export function normalizeType(type: string | null | undefined, fileName = ''): string {
  let t = String(type ?? '').split(';')[0].trim().toLowerCase()
  if (!t || t === 'application/octet-stream') t = EXT_TYPES[fileName.split('.').pop()?.toLowerCase() ?? ''] ?? t
  return ALIASES[t] ?? t
}

export function kindFromType(type: string): AttachmentKind {
  const t = normalizeType(type)
  return UPLOAD_TYPES[t]?.kind ?? (t.startsWith('image/') ? 'image' : t.startsWith('video/') ? 'video' : t.startsWith('audio/') ? 'audio' : 'file')
}

const at = (b: Buffer, sig: number[] | string, pos = 0) => {
  const bytes = typeof sig === 'string' ? [...sig].map(c => c.charCodeAt(0)) : sig
  return b.length >= pos + bytes.length && bytes.every((v, i) => b[pos + i] === v)
}

/** Does the file's leading bytes match what its type claims? */
export function magicOk(type: string, b: Buffer): boolean {
  switch (type) {
    case 'image/png': return at(b, [0x89, 0x50, 0x4e, 0x47])
    case 'image/jpeg': return at(b, [0xff, 0xd8, 0xff])
    case 'image/gif': return at(b, 'GIF8')
    case 'image/webp': return at(b, 'RIFF') && at(b, 'WEBP', 8)
    case 'application/pdf': return at(b, '%PDF')
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation': return at(b, 'PK')
    case 'application/msword':
    case 'application/vnd.ms-excel':
    case 'application/vnd.ms-powerpoint': return at(b, [0xd0, 0xcf, 0x11, 0xe0])
    case 'video/mp4':
    case 'video/quicktime':
    case 'audio/mp4':
    case 'audio/x-m4a': return at(b, 'ftyp', 4)
    case 'video/webm':
    case 'audio/webm': return at(b, [0x1a, 0x45, 0xdf, 0xa3])
    case 'audio/ogg': return at(b, 'OggS')
    case 'audio/mpeg': return at(b, 'ID3') || (b.length > 1 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0)
    case 'audio/wav': return at(b, 'RIFF') && at(b, 'WAVE', 8)
    case 'audio/aac': return at(b, [0xff, 0xf1]) || at(b, [0xff, 0xf9]) || at(b, 'ID3')
    case 'text/csv':
    case 'text/plain': return !b.subarray(0, 1024).includes(0)
    default: return false
  }
}

const TYPE_LABEL = (ext: string) => `a${/^[aeiou]/i.test(ext) ? 'n' : ''} ${ext.toUpperCase()} file`

/** inline for what a browser shows itself, attachment for the rest; the name is RFC 5987 encoded. */
export function dispositionFor(a: Pick<TeamAttachment, 'name' | 'type' | 'kind'>): string {
  const inline = a.kind === 'image' || a.kind === 'video' || a.kind === 'audio' || a.kind === 'voice' || normalizeType(a.type) === 'application/pdf'
  const ascii = (a.name || 'file').replace(/[^\w .-]/g, '_').slice(0, 150)
  const enc = encodeURIComponent(a.name || 'file').replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${enc}`
}

/** A stored attachment (new, keyed, or legacy with only a url) as the TeamAttachment shape, unsigned. */
export function normalizeAttachment(a: any): TeamAttachment {
  const type = String(a?.type ?? '')
  return {
    key: String(a?.key ?? ''),
    url: a?.key ? '' : String(a?.url ?? ''),
    name: String(a?.name ?? 'file'),
    type,
    size: Number(a?.size) || 0,
    kind: a?.kind ?? kindFromType(type),
    duration: a?.duration ?? null,
    width: a?.width ?? null,
    height: a?.height ?? null,
  }
}

/** What goes into the message row: the key and metadata, never a URL (a legacy copy keeps the url it had). */
export function storedAttachment(a: TeamAttachment): TeamAttachment | Omit<TeamAttachment, 'url'> {
  if (!a.key) return a
  const { url: _url, ...rest } = a
  return rest
}

/** A signed, short-lived link. A legacy row (url only) is signed when it came from the Team hub folder, else blanked. */
export async function signAttachment(a: TeamAttachment): Promise<TeamAttachment> {
  const s3 = await import('@/lib/shared/s3')
  if (a.key) return { ...a, url: await s3.presignObjectGet(a.key, 3600, { disposition: dispositionFor(a) }) }
  let ok = false
  try {
    ok = /\/(controller-)?team-hub\//.test(new URL(a.url).pathname)
  } catch {
    /* not a URL */
  }
  return { ...a, url: ok ? await s3.presignStoredUrl(a.url, 3600) : '' }
}

/** Stores one uploaded file under the member's own folder after type, size and magic-byte checks. */
export async function storeTeamUpload(memberId: string, file: File, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamAttachment> {
  const type = normalizeType(file.type, file.name)
  const info = UPLOAD_TYPES[type]
  if (!info) throw new TeamHubError(400, 'Attach an image, video, audio, PDF, Office, CSV or text file')
  if (!file.size) throw new TeamHubError(400, 'That file is empty')
  if (file.size > info.max) throw new TeamHubError(400, `${info.kind === 'image' ? 'Images' : 'Files'} are limited to ${info.max / MB} MB`)
  const bytes = Buffer.from(await file.arrayBuffer())
  if (!magicOk(type, bytes.subarray(0, 1024))) throw new TeamHubError(400, `That file doesn't look like ${TYPE_LABEL(info.ext)}`)
  const { putObjectBuffer } = await import('@/lib/shared/s3')
  const key = await putObjectBuffer(`${s.uploadPrefix}/${memberId}/${randomUUID()}.${info.ext}`, bytes, type)
  return signAttachment({ key, url: '', name: (file.name || 'file').slice(0, 200), type, size: file.size, kind: info.kind })
}

const clampNum = (v: unknown, max: number, int = false) => {
  const n = Number(v)
  if (v == null || !Number.isFinite(n) || n < 0) return null
  return Math.min(int ? Math.round(n) : n, max)
}

/** Posting: each key must be the poster's own upload and still in the bucket; type and size come from the bucket. */
export async function attachmentsFromInput(memberId: string, inputs: AttachmentInput[] | undefined, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamAttachment[]> {
  if (!inputs?.length) return []
  if (inputs.length > MAX_ATTACHMENTS) throw new TeamHubError(400, `Attach up to ${MAX_ATTACHMENTS} files`)
  const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  const re = new RegExp(`^${escape(s.uploadPrefix)}/${escape(memberId)}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(${KEY_EXTS.join('|')})$`)
  const { inspectObject } = await import('@/lib/shared/s3')
  return Promise.all(
    inputs.map(async i => {
      const m = re.exec(String(i.key))
      if (!m) throw new TeamHubError(400, 'That attachment is not yours to post')
      const obj = await inspectObject(i.key, 16)
      if (!obj) throw new TeamHubError(400, 'An attachment is missing, upload it again')
      const type = normalizeType(obj.contentType)
      const info = UPLOAD_TYPES[type]
      if (!info || info.ext !== m[1] || obj.size > info.max) throw new TeamHubError(400, 'That attachment is not allowed')
      return {
        key: i.key,
        url: '',
        name: String(i.name || 'file').slice(0, 200),
        type,
        size: obj.size,
        kind: info.kind === 'audio' && i.voice ? 'voice' : info.kind,
        duration: clampNum(i.duration, 86400),
        width: clampNum(i.width, 20000, true),
        height: clampNum(i.height, 20000, true),
      } satisfies TeamAttachment
    })
  )
}

/** Deletes the stored files of removed messages; a file another message still holds (a forwarded copy) stays. Best effort. */
export async function dropTeamUploads(rows: { attachments?: TeamAttachment[] | null }[], s: TeamScope = ADMIN_TEAM_SCOPE): Promise<void> {
  const keys = [...new Set(rows.flatMap(r => (r.attachments ?? []).map(a => a.key)).filter(k => k?.startsWith(`${s.uploadPrefix}/`)))]
  if (!keys.length) return
  try {
    const held = await s.db.queryMany<{ key: string }>(`SELECT DISTINCT att->>'key' AS key FROM ${s.tables.messages} x, jsonb_array_elements(x.attachments) att WHERE att->>'key' = ANY($1::text[])`, [keys])
    const { deleteObjectKey } = await import('@/lib/shared/s3')
    await Promise.all(keys.filter(k => !held.some(h => h.key === k)).map(k => deleteObjectKey(k)))
  } catch (err) {
    console.error('[team-hub] stored files not deleted', (err as Error)?.message)
  }
}
