import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { cleanupWorkflowData } from '@controller/lib/outreach/workflows/retention'
import { failure } from '../../_shared'

export const dynamic = 'force-dynamic'

// POST → { result: { runs, executions, at } }: purges data past retention now, skipping the hourly throttle.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ result: await cleanupWorkflowData({ force: true }) })
  } catch (e) {
    return failure(e)
  }
}
