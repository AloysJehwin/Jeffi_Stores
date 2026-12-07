import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getDashboardAnalytics, getDashboardPeriod, getDashboardActivity, type AnalyticsRange } from '@/lib/queries'
import { staffDashboardAnalytics, staffTopProducts } from '@/lib/i18n/content/staff-lists'
import type { ActivityChannel } from '@/lib/dashboard/activity-types'

export const dynamic = 'force-dynamic'

const RANGES: AnalyticsRange[] = ['today', '7d', '30d', '90d', 'month', 'year']
const CHANNELS: ActivityChannel[] = ['all', 'online', 'cod', 'business']

/**
 * Range-aware commerce analytics for the admin dashboard. Backs the interactive
 * range selector — the page server-renders an initial range, this route serves
 * subsequent range switches. One response carries every period-bound card: the
 * analytics, the funnel/top products/recent orders and the shipped/weekday activity
 * (`channel=` picks the weekday bars' channel).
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

    const rawChannel = request.nextUrl.searchParams.get('channel') as ActivityChannel | null
    const channel: ActivityChannel = rawChannel && CHANNELS.includes(rawChannel) ? rawChannel : 'all'

    const activityFor = (c: ActivityChannel) =>
      getDashboardActivity({ range, channel: c })
        .then(staffTopProducts)
        .catch(() => null)
    const [analytics, period, activity, weekActivity] = await Promise.all([
      getDashboardAnalytics(range).then(staffDashboardAnalytics),
      getDashboardPeriod(range).then(staffTopProducts),
      activityFor('all'),
      channel === 'all' ? null : activityFor(channel),
    ])
    // `activity` (all channels) feeds the shipped calendar; `weekActivity` the weekday bars under their channel chip.
    return NextResponse.json({ analytics, period, activity, weekActivity: weekActivity ?? activity })
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: e?.message || t('api.dashboard.analyticsFailed') }, { status: 500 })
  }
}
