import 'server-only'
import { atLeast, folderLevel, type DriveActor } from '@/lib/drive/access'
import { DriveError, logDriveAccess, readFileBytes, storeFile, type DriveFileRow } from '@/lib/drive/files'
import { createFolder, getFolder, homeFolder, listFolders } from '@/lib/drive/folders'
import { fileFor, listFolderFiles } from '@/lib/drive/listing'
import { DRIVE_MAX_FILE_BYTES, driveExt } from '@/lib/drive/types'
import { workspaceToken } from './connection'
import * as drive from './drive-api'
import { WorkspaceError } from './errors'
import { linksForFile, saveLink } from './links'
import type { TransferResult } from './types'

// Import (Google -> our Drive) and Save (our Drive -> Google). Only what the admin picked moves, only
// when they click. Neither file content nor names are logged.

export const MAX_ITEMS = 200
const MAX_DEPTH = 5
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)

type Meta = { ip?: string | null; userAgent?: string | null }

export const reasonOf = (err: unknown) => (err instanceof DriveError || err instanceof WorkspaceError ? err.message : 'Failed')
/** Errors that stop the whole run instead of skipping one item. */
export const isFatal = (err: unknown) => err instanceof WorkspaceError && ['not_connected', 'scope_missing', 'reconnect', 'not_configured'].includes(err.code)

/** Our allow-list goes by extension and sniffed bytes; Google's mime only names a file that has none. */
export const uploadMime = (name: string, mime: string) => (driveExt(name) ? '' : mime)

function run() {
  const result: TransferResult = { files: 0, folders: 0, skipped: [], more: false }
  let budget = MAX_ITEMS
  return {
    result,
    take() {
      if (budget > 0) return budget--
      result.more = true
      return 0
    },
    skip(name: string, err: unknown) {
      if (isFatal(err)) throw err
      result.skipped.push({ name, reason: typeof err === 'string' ? err : reasonOf(err) })
    },
  }
}

export async function importFromGoogle(
  actor: DriveActor,
  input: { ids: string[]; folderId: string | null; format: drive.ExportFormat },
  meta: Meta = {}
): Promise<TransferResult & { folderId: string }> {
  if (input.folderId && !(isUuid(input.folderId) && atLeast(await folderLevel(actor, input.folderId), 'edit'))) {
    throw new DriveError('You cannot add files to this folder', 403)
  }
  const token = await workspaceToken('drive', actor.review)
  const target = input.folderId ?? (await homeFolder(actor.adminId))
  const { result, take, skip } = run()

  const file = async (f: drive.GFile, into: string) => {
    if (!take()) return
    try {
      const got = await drive.downloadFile(token, f, input.format, DRIVE_MAX_FILE_BYTES)
      const row = await storeFile({ bytes: got.bytes, name: got.name, mime: uploadMime(got.name, got.mime), folderId: into, source: 'google_drive', adminId: actor.adminId })
      await saveLink({ fileId: row.id, google: f, contentSha: row.sha256 })
      await logDriveAccess({ fileId: row.id, folderId: into, adminId: actor.adminId, action: 'upload', ...meta })
      result.files++
    } catch (err) {
      skip(f.name, err)
    }
  }

  const visit = async (f: drive.GFile, into: string, depth: number): Promise<void> => {
    if (!drive.isFolder(f)) return file(f, into)
    if (depth > MAX_DEPTH) return skip(f.name, 'Nested too deep')
    if (!take()) return
    try {
      const folder = await createFolder(actor, { parentId: into, name: f.name, visibility: 'private' })
      result.folders++
      const children = await drive.listAll(token, f.id, MAX_ITEMS)
      if (children.more) result.more = true
      for (const child of children.files) await visit(child, folder.id, depth + 1)
    } catch (err) {
      skip(f.name, err)
    }
  }

  for (const id of input.ids.slice(0, MAX_ITEMS)) {
    try {
      await visit(await drive.getFile(token, id), target, 1)
    } catch (err) {
      skip('A selected item', err)
    }
  }
  return { ...result, folderId: target }
}

export async function saveToGoogle(
  actor: DriveActor,
  input: { fileIds: string[]; folderIds: string[]; googleFolderId: string },
  meta: Meta = {}
): Promise<TransferResult & { webViewLink: string | null }> {
  const token = await workspaceToken('drive', actor.review)
  const dest = await drive.getFile(token, input.googleFolderId)
  if (!drive.isFolder(dest)) throw new WorkspaceError('invalid', 'Choose a Google Drive folder')
  const { result, take, skip } = run()

  const upload = async (row: DriveFileRow, parent: string) => {
    if (!take()) return
    try {
      const copy = (await linksForFile(row.id)).find(l => l.google_parent_id === parent && l.google_mime && !drive.isNative({ mimeType: l.google_mime }))
      let update: string | undefined
      if (copy) {
        const now = await drive.getFile(token, copy.google_file_id).catch(err => {
          if (isFatal(err)) throw err
          return null
        })
        // Overwrite our copy only while nobody has edited it in Google; otherwise add a new one.
        const untouched = !!now && !now.trashed && !!copy.google_modified_at && Date.parse(now.modifiedTime ?? '') <= new Date(copy.google_modified_at).getTime()
        if (untouched && copy.content_sha === row.sha256) return skip(row.name, 'Already up to date in Google Drive')
        if (untouched) update = copy.google_file_id
      }
      const saved = await drive.uploadFile(token, { name: row.name, mime: row.mime_type, bytes: await readFileBytes(row), parent, fileId: update })
      await saveLink({ fileId: row.id, google: saved, parentId: parent, contentSha: row.sha256 })
      await logDriveAccess({ fileId: row.id, folderId: row.folder_id, adminId: actor.adminId, action: 'download', ...meta })
      result.files++
    } catch (err) {
      skip(row.name, err)
    }
  }

  const folder = async (id: string, parent: string, depth: number): Promise<void> => {
    const ours = await getFolder(actor, id)
    if (!ours) return skip('A folder', 'Not found')
    if (depth > MAX_DEPTH) return skip(ours.name, 'Nested too deep')
    if (!take()) return
    try {
      // Reuse a same-named folder so saving again does not multiply them.
      const existing = (await drive.listAll(token, parent, 1000)).files.find(f => drive.isFolder(f) && f.name === ours.name)
      const into = existing ?? (await drive.createFolder(token, ours.name, parent))
      result.folders++
      const listed = await listFolderFiles(actor, id, { limit: MAX_ITEMS, offset: 0 })
      if (listed && listed.total > listed.files.length) result.more = true
      for (const f of listed?.files ?? []) {
        const found = await fileFor(actor, f.id)
        if (found) await upload(found.row, into.id)
      }
      for (const sub of await listFolders(actor, id)) await folder(sub.id, into.id, depth + 1)
    } catch (err) {
      skip(ours.name, err)
    }
  }

  for (const id of input.fileIds.slice(0, MAX_ITEMS)) {
    const found = isUuid(id) ? await fileFor(actor, id) : null
    if (found) await upload(found.row, dest.id)
    else skip('A selected file', 'Only Drive files can be saved to Google Drive')
  }
  for (const id of input.folderIds.slice(0, MAX_ITEMS)) {
    if (isUuid(id)) await folder(id, dest.id, 1)
    else skip('A selected folder', 'This folder cannot be saved to Google Drive')
  }
  return { ...result, webViewLink: dest.webViewLink ?? null }
}
