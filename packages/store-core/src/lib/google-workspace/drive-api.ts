import 'server-only'
import { gfetch, gjson, jsonInit } from './client'
import { WorkspaceError } from './errors'
import {
  GOOGLE_DOC_MIME,
  GOOGLE_FOLDER_MIME,
  GOOGLE_SHEET_MIME,
  GOOGLE_SHORTCUT_MIME,
  GOOGLE_SLIDES_MIME,
  isGoogleId,
  type GoogleItem,
} from './types'

// Google Drive v3 (the `drive` scope): My Drive and shared drives.

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const FIELDS = 'id,name,mimeType,size,modifiedTime,webViewLink,parents,driveId,sha256Checksum,trashed,shortcutDetails(targetId,targetMimeType)'
const ALL = { supportsAllDrives: 'true' }

export interface GFile {
  id: string
  name: string
  mimeType: string
  size?: string
  modifiedTime?: string
  webViewLink?: string
  parents?: string[]
  driveId?: string
  sha256Checksum?: string
  trashed?: boolean
  shortcutDetails?: { targetId?: string; targetMimeType?: string }
}

const qs = (p: Record<string, string | undefined>) => new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1])).toString()
const literal = (v: string) => v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

export function assertId(id: unknown): asserts id is string {
  if (!isGoogleId(id)) throw new WorkspaceError('invalid', 'Invalid Google file id')
}

export const isFolder = (f: Pick<GFile, 'mimeType'>) => f.mimeType === GOOGLE_FOLDER_MIME
export const isNative = (f: Pick<GFile, 'mimeType'>) => f.mimeType.startsWith('application/vnd.google-apps.') && !isFolder(f)

export function toItem(f: GFile): GoogleItem {
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    isFolder: isFolder(f),
    isNative: isNative(f),
    size: f.size != null ? Number(f.size) : null,
    modifiedAt: f.modifiedTime ?? null,
    webViewLink: f.webViewLink ?? null,
    driveId: f.driveId ?? null,
  }
}

/** A shortcut stands for its target: show and transfer that. */
function resolveShortcut(f: GFile): GFile {
  const s = f.shortcutDetails
  return f.mimeType === GOOGLE_SHORTCUT_MIME && s?.targetId && s.targetMimeType ? { ...f, id: s.targetId, mimeType: s.targetMimeType } : f
}

interface Page {
  files?: GFile[]
  nextPageToken?: string
}

export async function listFiles(
  token: string,
  o: { parent?: string; search?: string; driveId?: string; pageToken?: string; pageSize?: number }
): Promise<{ files: GFile[]; nextPageToken: string | null }> {
  const where = ['trashed = false']
  if (o.search) where.push(`name contains '${literal(o.search.slice(0, 200))}'`)
  else {
    assertId(o.parent)
    where.push(`'${o.parent}' in parents`)
  }
  if (o.driveId) assertId(o.driveId)
  const page = await gjson<Page>(
    token,
    `${API}/files?${qs({
      ...ALL,
      includeItemsFromAllDrives: 'true',
      q: where.join(' and '),
      fields: `nextPageToken,files(${FIELDS})`,
      pageSize: String(Math.min(o.pageSize ?? 100, 200)),
      pageToken: o.pageToken,
      orderBy: o.search ? undefined : 'folder,name_natural',
      corpora: o.driveId ? 'drive' : o.search ? 'allDrives' : undefined,
      driveId: o.driveId,
    })}`
  )
  return { files: (page.files ?? []).map(resolveShortcut), nextPageToken: page.nextPageToken ?? null }
}

/** Every child of a folder, up to `max`. */
export async function listAll(token: string, parent: string, max: number): Promise<{ files: GFile[]; more: boolean }> {
  const files: GFile[] = []
  let pageToken: string | undefined
  do {
    const page = await listFiles(token, { parent, pageToken, pageSize: 200 })
    files.push(...page.files)
    pageToken = page.nextPageToken ?? undefined
  } while (pageToken && files.length < max)
  return { files: files.slice(0, max), more: !!pageToken || files.length > max }
}

export async function listSharedDrives(token: string): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = []
  let pageToken: string | undefined
  do {
    const page = await gjson<{ drives?: { id: string; name: string }[]; nextPageToken?: string }>(
      token,
      `${API}/drives?${qs({ pageSize: '100', fields: 'nextPageToken,drives(id,name)', pageToken })}`
    )
    out.push(...(page.drives ?? []))
    pageToken = page.nextPageToken
  } while (pageToken && out.length < 300)
  return out
}

export async function getFile(token: string, id: string): Promise<GFile> {
  assertId(id)
  return resolveShortcut(await gjson<GFile>(token, `${API}/files/${id}?${qs({ ...ALL, fields: FIELDS })}`))
}

export type ExportFormat = 'office' | 'pdf'

const OOXML = 'application/vnd.openxmlformats-officedocument'
const OFFICE: Record<string, { mime: string; ext: string }> = {
  [GOOGLE_DOC_MIME]: { mime: `${OOXML}.wordprocessingml.document`, ext: 'docx' },
  [GOOGLE_SHEET_MIME]: { mime: `${OOXML}.spreadsheetml.sheet`, ext: 'xlsx' },
  [GOOGLE_SLIDES_MIME]: { mime: `${OOXML}.presentationml.presentation`, ext: 'pptx' },
}

/** What a Google-native file exports to, or null when it can't be turned into a file (Forms, Sites, ...). */
export function exportTarget(mimeType: string, format: ExportFormat): { mime: string; ext: string } | null {
  if (!OFFICE[mimeType]) return null
  return format === 'pdf' ? { mime: 'application/pdf', ext: 'pdf' } : OFFICE[mimeType]
}

const withExt = (name: string, ext: string) => (name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`)

/** The file's bytes: as stored, or exported for Docs, Sheets and Slides. `maxBytes` is checked first. */
export async function downloadFile(token: string, f: GFile, format: ExportFormat, maxBytes: number): Promise<{ bytes: Buffer; name: string; mime: string }> {
  assertId(f.id)
  const tooLarge = () => new WorkspaceError('invalid', `Larger than ${Math.round(maxBytes / 1024 / 1024)} MB`, undefined, 413)
  let url: string
  let name = f.name
  let mime = f.mimeType
  if (isNative(f)) {
    const target = exportTarget(f.mimeType, format)
    if (!target) throw new WorkspaceError('invalid', 'This kind of Google file cannot be downloaded', undefined, 415)
    url = `${API}/files/${f.id}/export?${qs({ mimeType: target.mime })}`
    name = withExt(f.name, target.ext)
    mime = target.mime
  } else {
    if (Number(f.size ?? 0) > maxBytes) throw tooLarge()
    url = `${API}/files/${f.id}?${qs({ ...ALL, alt: 'media' })}`
  }
  const res = await gfetch(token, url, { signal: AbortSignal.timeout(180_000) })
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length > maxBytes) throw tooLarge()
  return { bytes, name, mime }
}

export async function createFolder(token: string, name: string, parent: string): Promise<GFile> {
  assertId(parent)
  return gjson<GFile>(token, `${API}/files?${qs({ ...ALL, fields: FIELDS })}`, jsonInit('POST', { name, mimeType: GOOGLE_FOLDER_MIME, parents: [parent] }))
}

/** Create a file in `parent`, or replace the content of `fileId` (resumable upload). */
export async function uploadFile(token: string, o: { name: string; mime: string; bytes: Buffer; parent?: string; fileId?: string }): Promise<GFile> {
  if (o.fileId) assertId(o.fileId)
  else assertId(o.parent)
  const start = await gfetch(token, `${UPLOAD}${o.fileId ? `/${o.fileId}` : ''}?${qs({ ...ALL, uploadType: 'resumable', fields: FIELDS })}`, {
    method: o.fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': o.mime, 'X-Upload-Content-Length': String(o.bytes.length) },
    // An update keeps the name and place Google already has.
    body: JSON.stringify(o.fileId ? {} : { name: o.name, parents: [o.parent] }),
  })
  const session = start.headers.get('location')
  if (!session || !session.startsWith('https://www.googleapis.com/')) throw new WorkspaceError('google')
  return gjson<GFile>(token, session, { method: 'PUT', headers: { 'Content-Type': o.mime }, body: new Uint8Array(o.bytes), signal: AbortSignal.timeout(180_000) })
}
