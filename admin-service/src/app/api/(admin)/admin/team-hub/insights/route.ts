import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getInsightsSeries } from '@/lib/queries'
import { parseInsightsQuery } from '@/lib/insights/series'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Messages per day across the store's team chats, behind the Overview's insights sheet.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const q = parseInsightsQuery(request.nextUrl.searchParams, ['all'])
  if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 })
  try {
    const series = await getInsightsSeries({
      table: 'team_messages',
      alias: 'tm',
      params: [],
      weeks: q.weeks,
      filter: q.filter,
      dateColumn: 'created_at',
      where: 'tm.deleted_at IS NULL',
      series: [{ key: 'messages', label: 'Messages' }],
    })
    return NextResponse.json({ series })
  } catch (err) {
    console.error('[team-hub insights]', err)
    return NextResponse.json({ error: await adminApi('failedToLoadInsights') }, { status: 500 })
  }
}
