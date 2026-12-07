import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getDashboardActivity } from '@/lib/queries'
import { staffTopProducts } from '@/lib/i18n/content/staff-lists'
import type { AnalyticsRange } from '@/lib/queries'
import type { ActivityChannel } from '@/lib/dashboard/activity-types'

export const dynamic = 'force-dynamic'

const WEEKS = [13, 26, 52]
const RANGES: AnalyticsRange[] = ['today', '7d', '30d', '90d', 'month', 'year']
const CHANNELS: ActivityChannel[] = ['all', 'online', 'cod', 'business']

/** Fulfilment activity (shipped calendar, rhythm, time to ship) behind the dashboard's "Orders shipped" drawer; `range=` windows it to the dashboard period. */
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

    const sp = request.nextUrl.searchParams
    const weeks = sp.has('weeks') ? Number(sp.get('weeks')) : 26
    const channel = sp.get('channel') ?? 'all'
    const rawRange = sp.get('range') as AnalyticsRange | null
    const range = rawRange && RANGES.includes(rawRange) ? rawRange : null
    if (!range && !WEEKS.includes(weeks)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.dashboard.weeksInvalid') }, { status: 400 })
    }
    if (!CHANNELS.includes(channel as ActivityChannel)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.dashboard.channelInvalid') }, { status: 400 })
    }

    const activity = await staffTopProducts(await getDashboardActivity({ weeks, channel: channel as ActivityChannel, range: range ?? undefined }))
    return NextResponse.json({ activity })
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: e?.message || t('api.dashboard.activityFailed') }, { status: 500 })
  }
}
