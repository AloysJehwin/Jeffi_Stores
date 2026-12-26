import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { storePeriod } from '@/lib/overview/store-period'
import { getTeamOverview } from '@/lib/overviews/team'

export const dynamic = 'force-dynamic'

// Owner-only (team:read), like the team page.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'team:read')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const sp = request.nextUrl.searchParams
  try {
    return NextResponse.json(await getTeamOverview(await storePeriod(sp.get('from'), sp.get('to'))))
  } catch (err) {
    console.error('[team overview]', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.overviewFailed') }, { status: 500 })
  }
}
