import { NextRequest, NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { keptBytes, keptFile } from '@controller/lib/outreach/reply-files'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string; fileId: string }> }
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id)

/** A file the contact sent on WhatsApp, kept under them (outreach/reply-files.ts): for the team, never public. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id, fileId } = await params
  if (!isId(id)) return NextResponse.json({ error: await controllerApi('invalidContactId') }, { status: 400 })
  try {
    const f = isId(fileId) ? await keptFile(id, fileId) : null
    if (!f) return NextResponse.json({ error: await controllerApi('notFound') }, { status: 404 })
    const bytes = await keptBytes(f)
    const name = (f.name || 'file').replace(/[^\x20-\x7e]|["\\]/g, '_')
    // Shown in place only for plain media; anything else downloads.
    const inline = /^(image\/(jpeg|png|webp|gif)|video\/|audio\/|application\/pdf)/.test(f.mime_type)
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': f.mime_type,
        'Content-Length': String(bytes.length),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (e) {
    console.error('[outreach] kept file unavailable', (e as Error)?.message ?? e)
    return NextResponse.json({ error: await controllerApi('teamWaMediaUnavailable') }, { status: 502 })
  }
}
