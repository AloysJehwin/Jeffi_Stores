import 'server-only'
import { storeFile, type DriveFileRow } from '@/lib/drive/files'
import { supportFolder } from '@/lib/drive/folders'
import type { AttachmentInput } from '../messages'
import type { SessionRow } from '../sessions'

export function attachmentOf(f: DriveFileRow): AttachmentInput {
  return {
    driveFileId: f.id,
    kind: f.kind as AttachmentInput['kind'],
    mime: f.mime_type,
    name: f.name,
    size: Number(f.size_bytes),
    width: f.width,
    height: f.height,
    duration: f.duration_seconds != null ? Number(f.duration_seconds) : null,
  }
}

/** A file the chat sends, kept in the store's private Drive under Support/<ticket>. */
export async function storeChatFile(session: Pick<SessionRow, 'id' | 'ticket_number'>, adminId: string, f: { bytes: Buffer; name: string; mime: string }): Promise<DriveFileRow> {
  const folderId = await supportFolder(session.ticket_number, session.id)
  return storeFile({ bytes: f.bytes, name: f.name, mime: f.mime, folderId, source: 'support', adminId })
}
