import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { pauseDays, setPauseDays } from '@controller/lib/ecom-campaigns/pause'
import { PAUSE } from '@controller/lib/ecom-campaigns/types'

export const dynamic = 'force-dynamic'

// GET → { days }: at least this long between two automatic messages to one person, whatever sends them.
// POST { days } → { days }.
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json({ days: await pauseDays() })
  } catch (e) {
    return failure(e, 'pause')
  }
}

export async function POST(req: NextRequest) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { days } = await body(req)
    if (!Number.isInteger(days) || days < PAUSE.min || days > PAUSE.max) return NextResponse.json({ error: `Pick ${PAUSE.min} to ${PAUSE.max} days` }, { status: 400 })
    await setPauseDays(days, me.email)
    return NextResponse.json({ days })
  } catch (e) {
    return failure(e, 'pause')
  }
}
