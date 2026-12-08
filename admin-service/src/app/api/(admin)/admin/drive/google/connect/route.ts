import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor } from '@/lib/drive/http'
import { consentUrl } from '@/lib/google-workspace/oauth'
import { isFeature } from '@/lib/google-workspace/types'
import { workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'

// Start Google sign-in for one feature (?feature=base|drive|docs): asks only for that feature's scope.
export async function GET(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const feature = request.nextUrl.searchParams.get('feature') ?? 'base'
  if (!isFeature(feature)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.drive.unknownFeature') }, { status: 400 })
  }
  try {
    return NextResponse.redirect(await consentUrl(request, actor.adminId, feature, actor.review))
  } catch (err) {
    return workspaceFailure(err, 'Google sign-in')
  }
}
