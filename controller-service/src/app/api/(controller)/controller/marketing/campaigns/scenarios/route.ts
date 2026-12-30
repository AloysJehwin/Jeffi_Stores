import { NextRequest, NextResponse } from 'next/server'
import { failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { listScenarios } from '@controller/lib/ecom-campaigns/scenarios/setup'

export const dynamic = 'force-dynamic'

// GET → { scenarios }: each automatic campaign with its switch, its results and how many people it matches now.
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json({ scenarios: await listScenarios() })
  } catch (e) {
    return failure(e, 'scenarios')
  }
}
