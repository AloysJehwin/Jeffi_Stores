import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor } from '@/lib/drive/http'
import { previewFile } from '@/lib/google-workspace/browse'
import { isGoogleId } from '@/lib/google-workspace/types'
import { workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Stream one Google file for preview; nothing is kept.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const { id } = await params
  if (!isGoogleId(id)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.drive.invalidFile') }, { status: 400 })
  }
  try {
    const f = await previewFile(id, actor.review)
    const download = request.nextUrl.searchParams.get('download') === '1'
    return new NextResponse(new Uint8Array(f.bytes), {
      headers: {
        'Content-Type': f.mime,
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    return workspaceFailure(err, 'Preview')
  }
}
