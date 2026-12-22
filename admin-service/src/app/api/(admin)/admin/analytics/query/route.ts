import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { QueryError, runWidgetQuery } from '@/lib/dashboards/run'

export const dynamic = 'force-dynamic'

// Runs one widget's query. Read-only: POST only because the query is a JSON body.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, null) // gate: runWidgetQuery checks every measure's and dimension's scope
  if (admin instanceof NextResponse) return admin
  const body = await request.json().catch(() => null)
  const t = await getTranslations('admin.analytics')
  try {
    const result = await runWidgetQuery(body, admin)
    return NextResponse.json({ result })
  } catch (err) {
    if (err instanceof QueryError) {
      return NextResponse.json({ error: t(err.code === 'forbidden' ? 'api.forbidden' : 'api.badRequest') }, { status: err.code === 'forbidden' ? 403 : 400 })
    }
    const timedOut = (err as { code?: string })?.code === '57014'
    console.error('[analytics] query', err)
    return NextResponse.json({ error: t(timedOut ? 'api.tooSlow' : 'api.queryFailed') }, { status: timedOut ? 504 : 500 })
  }
}
