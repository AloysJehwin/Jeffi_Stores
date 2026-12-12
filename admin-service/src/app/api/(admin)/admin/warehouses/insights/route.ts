import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getInsightsSeries } from '@/lib/queries'
import { parseInsightsQuery } from '@/lib/insights/series'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

/** Orders given a warehouse per day, automatically and by hand, behind the Overview's insights pop-over. */
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:read')
  if (admin instanceof NextResponse) return admin
  const q = parseInsightsQuery(request.nextUrl.searchParams)
  if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 })
  try {
    return NextResponse.json({
      series: await getInsightsSeries({
        table: 'orders',
        alias: 't',
        dateColumn: 'warehouse_assigned_at',
        series: [
          { key: 'auto', label: 'Automatic', where: "t.warehouse_assigned_by = 'auto'" },
          { key: 'manual', label: 'Manual', where: "t.warehouse_assigned_by = 'manual'" },
        ],
        top: { label: "COALESCE((SELECT w.code FROM warehouses w WHERE w.id = t.warehouse_id), 'none')" },
        weeks: q.weeks,
        filter: q.filter,
      }),
    })
  } catch (err) {
    console.error('[warehouses insights]', err)
    return NextResponse.json({ error: await adminApi('failedToLoadInsights') }, { status: 500 })
  }
}
