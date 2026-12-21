import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { controllerApi } from '@/lib/i18n/api-text'
import { readUpload } from '@/lib/shared/form-file'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { MEDIA_MAX_BYTES, sendMedia, sendableMime } from '@controller/lib/team-whatsapp/deliver'
import { refusalResponse } from '@controller/lib/team-whatsapp/refusal'

export const dynamic = 'force-dynamic'

/** A file (multipart: file, caption?) from the Team WhatsApp number. Inside the 24-hour window only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  const up = await readUpload(request, 'team-whatsapp media')
  if ('error' in up) return NextResponse.json({ error: await controllerApi('noFileProvided') }, { status: 400 })
  if (up.bytes.length > MEDIA_MAX_BYTES) return NextResponse.json({ error: await controllerApi('teamWaFileTooLarge') }, { status: 413 })
  if (!sendableMime(up.mime)) return NextResponse.json({ error: await controllerApi('teamWaUnsupportedFile') }, { status: 415 })
  const caption = (up.field('caption') ?? '').trim().slice(0, 1024) || null
  const r = await sendMedia(id, { id: p.controllerUserId, name: p.name }, { bytes: up.bytes, mime: up.mime, name: up.name }, caption)
  if (!r.ok) return refusalResponse(r.code)
  await auditSupport(
    p,
    {
      action: 'send',
      entityType: 'team_wa_conversation',
      entityId: id,
      summary: `Team WhatsApp media: ${r.message.status}`,
      metadata: { messageId: r.message.id, kind: 'media', status: r.message.status, error: r.message.error },
    },
    request
  )
  return NextResponse.json({ message: r.message }, { status: 201 })
}
