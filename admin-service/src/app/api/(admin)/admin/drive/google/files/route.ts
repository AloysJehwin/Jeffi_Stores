import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor } from '@/lib/drive/http'
import { browse } from '@/lib/google-workspace/browse'
import { isGoogleId } from '@/lib/google-workspace/types'
import { workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'

// Browse or search the linked Google Drive. drive:write: it shows the whole account, not our folders.
export async function GET(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const p = request.nextUrl.searchParams
  const folder = p.get('folder') || 'root'
  const driveId = p.get('drive') || undefined
  if (!isGoogleId(folder) || (driveId && !isGoogleId(driveId))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.drive.invalidFolder') }, { status: 400 })
  }
  try {
    const out = await browse({ folder, driveId, search: (p.get('q') ?? '').trim(), pageToken: p.get('pageToken') || undefined, review: actor.review })
    return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return workspaceFailure(err, 'Google Drive')
  }
}
