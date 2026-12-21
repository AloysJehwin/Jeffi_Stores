import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { controllerApi } from '@/lib/i18n/api-text'
import { supportGate } from '@controller/lib/owner-support/access'
import { mediaBytes } from '@controller/lib/team-whatsapp/deliver'
import { getMessageRow } from '@controller/lib/team-whatsapp/store'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string; messageId: string }> }
const uuid = z.string().uuid()

/** A message's file, downloaded on demand (ours from the bucket, theirs through the team sender). Never a provider URL. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const { id, messageId } = await params
  const row = uuid.safeParse(id).success && uuid.safeParse(messageId).success ? await getMessageRow(id, messageId) : null
  const media = row?.media && typeof row.media === 'object' ? (row.media as { ref?: string; mime?: string | null; name?: string | null }) : null
  if (!media?.ref) return NextResponse.json({ error: await controllerApi('teamWaMediaNotFound') }, { status: 404 })
  try {
    const got = await mediaBytes(media)
    const name = (media.name || 'file').replace(/[^\x20-\x7e]|["\\]/g, '_')
    // Shown in place only for plain media; anything else (an SVG, HTML) downloads.
    const inline = /^(image\/(jpeg|png|webp|gif)|video\/|audio\/|application\/pdf)/.test(got.mime)
    return new NextResponse(new Uint8Array(got.bytes), {
      headers: {
        'Content-Type': got.mime,
        'Content-Length': String(got.bytes.length),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (e) {
    console.error('[team-whatsapp] media download failed', (e as Error)?.message ?? e)
    return NextResponse.json({ error: await controllerApi('teamWaMediaUnavailable') }, { status: 502 })
  }
}
