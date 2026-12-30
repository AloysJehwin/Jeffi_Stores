import 'server-only'
import { query, queryMany } from '@/lib/shared/db'
import type { GFile } from './drive-api'

// drive_google_links: which of our files has a copy (or an original) in Google Drive.

export interface LinkRow {
  id: string
  file_id: string | null
  sync_folder_id: string | null
  google_file_id: string
  google_parent_id: string | null
  web_view_link: string | null
  google_mime: string | null
  google_modified_at: string | Date | null
  content_sha: string | null
}

export async function saveLink(l: { fileId: string; google: GFile; parentId?: string | null; contentSha: string | null; syncFolderId?: string | null }): Promise<void> {
  await query(
    `INSERT INTO drive_google_links
       (file_id, sync_folder_id, google_file_id, google_parent_id, web_view_link, google_mime, google_modified_at, content_sha)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (file_id, google_file_id) DO UPDATE SET
       sync_folder_id = COALESCE(EXCLUDED.sync_folder_id, drive_google_links.sync_folder_id),
       google_parent_id = COALESCE(EXCLUDED.google_parent_id, drive_google_links.google_parent_id),
       web_view_link = EXCLUDED.web_view_link, google_mime = EXCLUDED.google_mime,
       google_modified_at = EXCLUDED.google_modified_at, content_sha = EXCLUDED.content_sha, synced_at = now()`,
    [
      l.fileId,
      l.syncFolderId ?? null,
      l.google.id,
      l.parentId ?? l.google.parents?.[0] ?? null,
      l.google.webViewLink ?? null,
      l.google.mimeType,
      l.google.modifiedTime ?? null,
      l.contentSha,
    ]
  )
}

export const linksForFile = (fileId: string) => queryMany<LinkRow>(`SELECT * FROM drive_google_links WHERE file_id = $1 ORDER BY synced_at DESC`, [fileId])

/** Everything that could pair a folder's files with a Google folder's: its sync links and any link to either side. */
export const linksForFolder = (folderId: string, googleIds: string[], fileIds: string[]) =>
  queryMany<LinkRow>(
    `SELECT * FROM drive_google_links
      WHERE sync_folder_id = $1 OR google_file_id = ANY($2::text[]) OR file_id = ANY($3::uuid[])
      ORDER BY (sync_folder_id = $1) DESC NULLS LAST, synced_at DESC`,
    [folderId, googleIds, fileIds]
  )
