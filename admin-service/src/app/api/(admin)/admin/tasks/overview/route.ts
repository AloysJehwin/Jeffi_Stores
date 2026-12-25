import { NextRequest, NextResponse } from 'next/server'
import { filterScope, normalizeQuery } from '@jeffi/list-filters'
import { requireAdminScope } from '@/lib/auth/jwt'
import { storePeriod } from '@/lib/overview/store-period'
import { getTaskOverview } from '@/lib/overviews/tasks'
import { TASKS_ENTITY } from '@/lib/filters/entities/tasks'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  try {
    // The list's filters, but not its created date (the period owns from / to) nor its My tasks /
    // Open presets: the overview is the team's open, overdue and completed work.
    const scope = filterScope(TASKS_ENTITY, normalizeQuery(TASKS_ENTITY, sp), {
      omit: ['created', 'scope', 'status'],
      ctx: { adminId: admin.adminId },
    })
    return NextResponse.json(await getTaskOverview(await storePeriod(sp.get('from'), sp.get('to')), scope))
  } catch (err) {
    console.error('[tasks overview]', err)
    return NextResponse.json({ error: await adminApi('failedToLoadOverview') }, { status: 500 })
  }
}
