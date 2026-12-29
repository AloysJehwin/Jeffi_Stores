import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { atLeast, folderLevel, type DriveActor } from '@/lib/drive/access'
import { DriveError, logDriveAccess, readFileBytes, replaceFileContent, storeFile, type DriveFileRow } from '@/lib/drive/files'
import { classifyDriveUpload, DRIVE_MAX_FILE_BYTES, staysOutOfGoogle } from '@/lib/drive/types'
import { workspaceToken } from './connection'
import * as drive from './drive-api'
import { WorkspaceError } from './errors'
import { linksForFolder, saveLink, type LinkRow } from './links'
import { isFatal, isUuid, MAX_ITEMS, reasonOf, uploadMime } from './transfer'
import type { SyncLink, SyncResult } from './types'

// One of our folders <-> one Google Drive folder, only on "Sync now". Both directions, the newer side
// wins, and nothing is ever deleted: when one side removes a file the other keeps it and it is not
// brought back. Google Docs, Sheets and Slides are pulled as Office files and never written over.

const MAX_DEPTH = 4
const running = new Set<string>()

interface FolderLinkRow {
  folder_id: string
  synced_under: string | null
  google_folder_id: string
  google_folder_name: string
  web_view_link: string | null
  last_synced_at: string | Date | null
}

type OurFile = DriveFileRow & { updated_at: string | Date }

const toLink = (r: FolderLinkRow): SyncLink => ({
  folderId: r.folder_id,
  googleFolderId: r.google_folder_id,
  googleFolderName: r.google_folder_name,
  webViewLink: r.web_view_link,
  lastSyncedAt: r.last_synced_at ? new Date(r.last_synced_at).toISOString() : null,
  syncedUnder: r.synced_under,
})

const folderLink = (folderId: string) => queryOne<FolderLinkRow>(`SELECT * FROM drive_google_folders WHERE folder_id = $1`, [folderId])

export async function syncLink(actor: DriveActor, folderId: string): Promise<SyncLink | null> {
  if (!isUuid(folderId) || !(await folderLevel(actor, folderId))) return null
  const row = await folderLink(folderId)
  return row ? toLink(row) : null
}

async function editableFolder(actor: DriveActor, folderId: string) {
  if (!isUuid(folderId) || !atLeast(await folderLevel(actor, folderId), 'edit')) throw new DriveError('You cannot change this folder', 403)
  const folder = await queryOne<{ id: string; system_key: string | null }>(`SELECT id, system_key FROM drive_folders WHERE id = $1 AND deleted_at IS NULL`, [folderId])
  if (!folder) throw new DriveError('Folder not found', 404)
  // They hold what people sent and were sent; a sync must neither rewrite nor copy it.
  if (staysOutOfGoogle(folder.system_key)) throw new DriveError('Folders with files from chats cannot be synced', 400)
  return folder
}

export async function linkFolder(actor: DriveActor, folderId: string, googleFolderId: string): Promise<SyncLink> {
  await editableFolder(actor, folderId)
  if ((await folderLink(folderId))?.synced_under) throw new DriveError('This folder is already part of a synced folder', 409)
  const token = await workspaceToken('drive', actor.review)
  const g = await drive.getFile(token, googleFolderId)
  const root = await drive.getFile(token, 'root')
  // A folder, not a whole Drive.
  if (!drive.isFolder(g) || g.trashed) throw new WorkspaceError('invalid', 'Choose a Google Drive folder')
  if (g.id === root.id || g.id === g.driveId) throw new WorkspaceError('invalid', 'Choose a folder inside the Drive, not the whole Drive')
  const row = await queryOne<FolderLinkRow>(
    `INSERT INTO drive_google_folders (folder_id, google_folder_id, google_folder_name, web_view_link, linked_by_admin_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (folder_id) DO UPDATE SET google_folder_id = EXCLUDED.google_folder_id, google_folder_name = EXCLUDED.google_folder_name,
       web_view_link = EXCLUDED.web_view_link, linked_by_admin_id = EXCLUDED.linked_by_admin_id, last_synced_at = NULL
     RETURNING *`,
    [folderId, g.id, g.name.slice(0, 255), g.webViewLink ?? null, actor.adminId]
  )
  return toLink(row!)
}

export async function unlinkFolder(actor: DriveActor, folderId: string): Promise<void> {
  await editableFolder(actor, folderId)
  await query(
    `WITH gone AS (DELETE FROM drive_google_folders WHERE folder_id = $1 OR synced_under = $1 RETURNING folder_id)
     UPDATE drive_google_links SET sync_folder_id = NULL WHERE sync_folder_id IN (SELECT folder_id FROM gone)`,
    [folderId]
  )
}

interface Run {
  actor: DriveActor
  token: string
  rootId: string
  budget: number
  result: SyncResult
  meta: { ip?: string | null; userAgent?: string | null }
}

function take(run: Run): boolean {
  if (run.budget > 0) {
    run.budget--
    return true
  }
  run.result.more = true
  return false
}

function skip(run: Run, name: string, err: unknown) {
  if (isFatal(err)) throw err
  run.result.skipped.push({ name, reason: typeof err === 'string' ? err : reasonOf(err) })
}

const time = (v: string | Date | null | undefined) => (v ? new Date(v).getTime() : 0)

/** The name a Google file has on our side (Docs, Sheets and Slides gain an Office extension). */
function localName(g: drive.GFile): string | null {
  if (!drive.isNative(g)) return g.name
  const target = drive.exportTarget(g.mimeType, 'office')
  if (!target) return null
  return g.name.toLowerCase().endsWith(`.${target.ext}`) ? g.name : `${g.name}.${target.ext}`
}

async function pullNew(run: Run, folderId: string, g: drive.GFile, name: string) {
  if (!classifyDriveUpload(name, uploadMime(name, g.mimeType))) return skip(run, name, 'This file type is not allowed')
  if (!take(run)) return
  try {
    const got = await drive.downloadFile(run.token, g, 'office', DRIVE_MAX_FILE_BYTES)
    const row = await storeFile({ bytes: got.bytes, name: got.name, mime: uploadMime(got.name, got.mime), folderId, source: 'google_drive', adminId: run.actor.adminId })
    await saveLink({ fileId: row.id, google: g, contentSha: row.sha256, syncFolderId: folderId })
    await logDriveAccess({ fileId: row.id, folderId, adminId: run.actor.adminId, action: 'upload', ...run.meta })
    run.result.pulled++
  } catch (err) {
    skip(run, name, err)
  }
}

async function pushNew(run: Run, folderId: string, ours: OurFile, parent: string) {
  if (!take(run)) return
  try {
    const saved = await drive.uploadFile(run.token, { name: ours.name, mime: ours.mime_type, bytes: await readFileBytes(ours), parent })
    await saveLink({ fileId: ours.id, google: saved, parentId: parent, contentSha: ours.sha256, syncFolderId: folderId })
    await logDriveAccess({ fileId: ours.id, folderId, adminId: run.actor.adminId, action: 'download', ...run.meta })
    run.result.pushed++
  } catch (err) {
    skip(run, ours.name, err)
  }
}

/** A file on both sides: move the newer content across, if either changed. */
async function reconcile(run: Run, folderId: string, ours: OurFile, g: drive.GFile, link: LinkRow | null, parent: string) {
  const native = drive.isNative(g)
  const keep = (google: drive.GFile, sha: string | null) => saveLink({ fileId: ours.id, google, parentId: parent, contentSha: sha, syncFolderId: folderId })
  try {
    let from: 'google' | 'ours'
    if (!link) {
      // First time these two meet (same name).
      if (g.sha256Checksum && g.sha256Checksum === ours.sha256) {
        await keep(g, ours.sha256)
        run.result.linked++
        return
      }
      from = native || time(g.modifiedTime) > time(ours.updated_at) ? 'google' : 'ours'
    } else {
      const ourChange = ours.sha256 !== link.content_sha
      const googleChange = !link.google_modified_at || time(g.modifiedTime) > time(link.google_modified_at)
      if (!ourChange && !googleChange) {
        if (link.sync_folder_id !== folderId) {
          await keep(g, link.content_sha)
          run.result.linked++
        }
        return
      }
      if (native && !googleChange) return skip(run, ours.name, 'Changes here are not written into Google Docs, Sheets or Slides')
      from = ourChange && googleChange ? (native || time(g.modifiedTime) > time(ours.updated_at) ? 'google' : 'ours') : googleChange ? 'google' : 'ours'
    }
    if (!take(run)) return
    if (from === 'google') {
      const attached = await queryOne(`SELECT 1 FROM support_message_attachments WHERE drive_file_id = $1 LIMIT 1`, [ours.id])
      if (attached) return skip(run, ours.name, 'Sent in a support chat, so it is not replaced')
      const got = await drive.downloadFile(run.token, g, 'office', DRIVE_MAX_FILE_BYTES)
      const row = await replaceFileContent(ours, { bytes: got.bytes, mime: uploadMime(ours.name, got.mime) })
      await keep(g, row.sha256)
      await logDriveAccess({ fileId: ours.id, folderId, adminId: run.actor.adminId, action: 'upload', ...run.meta })
      run.result.pulled++
    } else {
      const saved = await drive.uploadFile(run.token, { name: ours.name, mime: ours.mime_type, bytes: await readFileBytes(ours), fileId: g.id })
      await keep(saved, ours.sha256)
      await logDriveAccess({ fileId: ours.id, folderId, adminId: run.actor.adminId, action: 'download', ...run.meta })
      run.result.pushed++
    }
  } catch (err) {
    skip(run, ours.name, err)
  }
}

async function syncFiles(run: Run, folderId: string, parent: string, googleFiles: drive.GFile[]) {
  const ours = await queryMany<OurFile>(`SELECT * FROM drive_files WHERE folder_id = $1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1000`, [folderId])
  const links = await linksForFolder(folderId, googleFiles.map(g => g.id), ours.map(f => f.id))
  const ourById = new Map(ours.map(f => [f.id, f]))
  const gById = new Map(googleFiles.map(g => [g.id, g]))
  const doneOurs = new Set<string>()
  const doneG = new Set<string>()

  const pairs: { ours: OurFile; g: drive.GFile; link: LinkRow | null }[] = []
  const pair = (o: OurFile, g: drive.GFile, link: LinkRow | null) => {
    doneOurs.add(o.id)
    doneG.add(g.id)
    pairs.push({ ours: o, g, link })
  }

  // 1. Already linked, with both ends present.
  for (const l of links) {
    const o = l.file_id ? ourById.get(l.file_id) : undefined
    const g = gById.get(l.google_file_id)
    if (o && g && !doneOurs.has(o.id) && !doneG.has(g.id)) pair(o, g, l)
  }
  // 2. Same name on both sides (also how a re-uploaded replacement finds its partner).
  const byName = new Map(ours.filter(f => !doneOurs.has(f.id)).map(f => [f.name.toLowerCase(), f]))
  for (const g of googleFiles) {
    const name = localName(g)?.toLowerCase()
    const o = name ? byName.get(name) : undefined
    if (!doneG.has(g.id) && o && !doneOurs.has(o.id)) pair(o, g, null)
  }
  // 3. Synced here before and the other end is gone: leave what remains alone.
  for (const l of links) {
    if (l.sync_folder_id !== folderId) continue
    if (gById.has(l.google_file_id)) doneG.add(l.google_file_id)
    if (l.file_id && ourById.has(l.file_id)) doneOurs.add(l.file_id)
  }

  for (const p of pairs) await reconcile(run, folderId, p.ours, p.g, p.link, parent)
  for (const g of googleFiles) {
    if (doneG.has(g.id)) continue
    const name = localName(g)
    if (name) await pullNew(run, folderId, g, name)
    else skip(run, g.name, 'This kind of Google file cannot be downloaded')
  }
  for (const o of ours) if (!doneOurs.has(o.id)) await pushNew(run, folderId, o, parent)
}

const rememberFolder = (run: Run, folderId: string, g: drive.GFile) =>
  query(
    `INSERT INTO drive_google_folders (folder_id, synced_under, google_folder_id, google_folder_name, web_view_link, linked_by_admin_id)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (folder_id) DO NOTHING`,
    [folderId, run.rootId, g.id, g.name.slice(0, 255), g.webViewLink ?? null, run.actor.adminId]
  )

async function syncDir(run: Run, folderId: string, parent: string, depth: number): Promise<void> {
  const listed = await drive.listAll(run.token, parent, 1000)
  if (listed.more) run.result.more = true
  await syncFiles(run, folderId, parent, listed.files.filter(f => !drive.isFolder(f)))

  const googleFolders = listed.files.filter(drive.isFolder)
  const ourFolders = await queryMany<{ id: string; name: string; system_key: string | null }>(
    `SELECT id, name, system_key FROM drive_folders WHERE parent_id = $1 AND deleted_at IS NULL`,
    [folderId]
  )
  if (!googleFolders.length && !ourFolders.length) return
  if (depth >= MAX_DEPTH) {
    run.result.skipped.push({ name: 'Deeper folders', reason: 'Nested too deep' })
    return
  }
  const mapped = await queryMany<FolderLinkRow>(
    `SELECT * FROM drive_google_folders WHERE synced_under = $1 OR folder_id = ANY($2::uuid[])`,
    [run.rootId, ourFolders.map(f => f.id)]
  )
  // A subfolder the user linked on its own syncs on its own.
  const own = new Set(mapped.filter(m => !m.synced_under).map(m => m.folder_id))
  const used = new Set<string>(own)

  for (const g of googleFolders) {
    const known = mapped.find(m => m.synced_under === run.rootId && m.google_folder_id === g.id)
    let target: string | undefined
    if (known) {
      // Ours was removed or moved away: do not bring it back.
      target = ourFolders.find(f => f.id === known.folder_id)?.id
      if (!target) continue
    } else {
      target = ourFolders.find(f => !used.has(f.id) && f.name.toLowerCase() === g.name.toLowerCase())?.id
      if (!target) {
        if (!take(run)) continue
        const made = await queryOne<{ id: string }>(
          `INSERT INTO drive_folders (parent_id, name, owner_admin_id, visibility) VALUES ($1, $2, $3, 'private') RETURNING id`,
          [folderId, g.name.slice(0, 160), run.actor.adminId]
        )
        target = made!.id
      }
      await rememberFolder(run, target, g)
    }
    used.add(target)
    await syncDir(run, target, g.id, depth + 1)
  }

  for (const f of ourFolders) {
    if (used.has(f.id) || staysOutOfGoogle(f.system_key) || mapped.some(m => m.folder_id === f.id)) continue
    if (!take(run)) continue
    try {
      const made = await drive.createFolder(run.token, f.name, parent)
      await rememberFolder(run, f.id, made)
      await syncDir(run, f.id, made.id, depth + 1)
    } catch (err) {
      skip(run, f.name, err)
    }
  }
}

export async function syncNow(actor: DriveActor, folderId: string, meta: Run['meta'] = {}): Promise<SyncResult> {
  await editableFolder(actor, folderId)
  const link = await folderLink(folderId)
  if (!link) throw new DriveError('This folder is not linked to Google Drive', 404)
  const lock = `${(await resolveTenantId().catch(() => null)) ?? 'platform'}:${link.synced_under ?? folderId}`
  if (running.has(lock)) throw new DriveError('A sync of this folder is already running', 409)
  running.add(lock)
  try {
    const token = await workspaceToken('drive', actor.review)
    const g = await drive.getFile(token, link.google_folder_id)
    if (g.trashed) throw new WorkspaceError('not_found', 'The Google Drive folder is in the trash. Unlink it or restore it in Google Drive.')
    const run: Run = { actor, token, rootId: link.synced_under ?? folderId, budget: MAX_ITEMS, meta, result: { pulled: 0, pushed: 0, linked: 0, skipped: [], more: false } }
    await syncDir(run, folderId, link.google_folder_id, 0)
    await query(`UPDATE drive_google_folders SET last_synced_at = now() WHERE folder_id = $1`, [folderId])
    return run.result
  } finally {
    running.delete(lock)
  }
}
