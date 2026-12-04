import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { FAILURE_PERIODS, topFailures, type FailurePeriod } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID } from '../../_shared'

export const dynamic = 'force-dynamic'

const Query = z.object({ period: z.enum(Object.keys(FAILURE_PERIODS) as [FailurePeriod, ...FailurePeriod[]]).default('24h'), workflowId: z.string().regex(UUID, 'Invalid id').optional() })

// GET ?period=24h|7d|30d&workflowId → { since, groups }: failed runs grouped by workflow, node and error code.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const parsed = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(await topFailures(parsed.data.period, { workflowId: parsed.data.workflowId }))
  } catch (e) {
    return failure(e)
  }
}
