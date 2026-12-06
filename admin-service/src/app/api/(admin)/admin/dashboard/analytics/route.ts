import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getDashboardAnalytics, type AnalyticsRange } from '@/lib/queries'
import { staffDashboardAnalytics } from '@/lib/i18n/content/staff-lists'

export const dynamic = 'force-dynamic'

const RANGES: AnalyticsRange[] = ['today', '7d', '30d', '90d', 'month', 'year']

/**
 * Range-aware commerce analytics for the admin dashboard. Backs the interactive
 * range selector — the page server-renders an initial range, this route serves
 * subsequent range switches.
 */
export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'dashboard:read')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    const raw = request.nextUrl.searchParams.get('range') || '30d'
    const range: AnalyticsRange = RANGES.includes(raw as AnalyticsRange) ? (raw as AnalyticsRange) : '30d'

    const analytics = await staffDashboardAnalytics(await getDashboardAnalytics(range))
    return NextResponse.json({ analytics })
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: e?.message || t('api.dashboard.analyticsFailed') }, { status: 500 })
  }
}
