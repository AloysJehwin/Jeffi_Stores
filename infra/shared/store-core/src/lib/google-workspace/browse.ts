import 'server-only'
import { workspaceToken } from './connection'
import * as drive from './drive-api'
import { WorkspaceError } from './errors'
import type { GoogleItem } from './types'

// Browsing and previewing Google Drive: read straight from Google, nothing is stored.

export const PREVIEW_MAX_BYTES = 25 * 1024 * 1024
// Types a browser shows without running anything in them.
const PREVIEWABLE = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|ogg|wav|x-wav|aac)|application\/pdf)$/

export async function browse(o: { folder: string; search: string; driveId?: string; pageToken?: string; review?: boolean }): Promise<{
  items: GoogleItem[]
  nextPageToken: string | null
  sharedDrives: { id: string; name: string }[]
}> {
  const token = await workspaceToken('drive', o.review)
  const atRoot = o.folder === 'root' && !o.search && !o.pageToken
  const [page, sharedDrives] = await Promise.all([
    drive.listFiles(token, { parent: o.folder, search: o.search || undefined, driveId: o.search ? undefined : o.driveId, pageToken: o.pageToken }),
    atRoot ? drive.listSharedDrives(token) : Promise.resolve([]),
  ])
  return { items: page.files.map(drive.toItem), nextPageToken: page.nextPageToken, sharedDrives }
}

export async function previewFile(id: string, review = false): Promise<{ bytes: Buffer; name: string; mime: string }> {
  const token = await workspaceToken('drive', review)
  const f = await drive.getFile(token, id)
  const type = drive.isNative(f) ? drive.exportTarget(f.mimeType, 'pdf')?.mime : f.mimeType
  if (!type || !PREVIEWABLE.test(type)) throw new WorkspaceError('invalid', 'No preview for this file type. Open it in Google.', undefined, 415)
  return drive.downloadFile(token, f, 'pdf', PREVIEW_MAX_BYTES)
}
