import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { requireController } from '@/lib/controller-auth/gate'
import { getS3Url, putObjectBuffer } from '@/lib/shared/s3'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
const TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/csv': 'csv',
}

// Uploads one file for a message; the message then carries the returned { url, name, type, size }. Readers get signed links.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a file' }, { status: 400 })
  const ext = TYPES[file.type]
  if (!ext) return NextResponse.json({ error: 'Attach an image, PDF, text or CSV file' }, { status: 400 })
  if (file.size > MAX_ATTACHMENT_BYTES) return NextResponse.json({ error: 'Files are limited to 10 MB' }, { status: 400 })
  try {
    const key = await putObjectBuffer(`controller-team-hub/${me.userId}/${randomUUID()}.${ext}`, Buffer.from(await file.arrayBuffer()), file.type)
    return NextResponse.json({ attachment: { url: await getS3Url(key), name: file.name.slice(0, 200), type: file.type, size: file.size } }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub attachments')
  }
}
