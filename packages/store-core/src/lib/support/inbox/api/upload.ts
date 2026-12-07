import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { storeFile, logDriveAccess, DriveError } from '@/lib/drive/files'
import { supportFolder } from '@/lib/drive/folders'
import { UPLOAD_MAX_BYTES } from '@/lib/shared/upload-limits'
import type { ChatCtx } from './ctx'

// An agent's upload for a reply, kept in the chat's Drive folder (Support and the WhatsApp page).
export async function uploadChatAttachment(request: NextRequest, { admin, session }: ChatCtx) {
  try {
    const form = await request.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return NextResponse.json({ error: 'No file' }, { status: 400 })
    const f = await storeFile({
      bytes: Buffer.from(await file.arrayBuffer()),
      name: file.name,
      mime: file.type,
      folderId: await supportFolder(session.ticket_number, session.id),
      source: 'support',
      adminId: admin.adminId,
      maxBytes: UPLOAD_MAX_BYTES,
    })
    logDriveAccess({ fileId: f.id, adminId: admin.adminId, action: 'upload', ip: request.headers.get('x-forwarded-for'), userAgent: request.headers.get('user-agent') }).catch(() => {})
    return NextResponse.json({ attachment: { id: f.id, kind: f.kind, mime: f.mime_type, name: f.name, size: Number(f.size_bytes), width: f.width, height: f.height } })
  } catch (err) {
    if (err instanceof DriveError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[support] agent upload', err)
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  }
}
