import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parsePeriod } from '@/lib/overview/period'
import { getAgentOverview } from '@/lib/overviews/agent'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'agent:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  try {
    return NextResponse.json(await getAgentOverview(parsePeriod(sp.get('from'), sp.get('to'))))
  } catch (err) {
    console.error('[agent overview]', err)
    return NextResponse.json({ error: await adminApi('failedToLoadOverview') }, { status: 500 })
  }
}
