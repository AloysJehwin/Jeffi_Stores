import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { searchRuns } from '@controller/lib/outreach/workflows/runs'
import { RUN_SOURCES, RUN_STATUSES } from '@controller/lib/outreach/workflows/types'
import { failure, UUID } from '../_shared'

export const dynamic = 'force-dynamic'

const uuid = z.string().regex(UUID, 'Invalid id')
const Query = z.object({
  workflowId: uuid.optional(),
  executionId: uuid.optional(),
  status: z.enum(RUN_STATUSES).optional(),
  source: z.enum(RUN_SOURCES).optional(),
  test: z.enum(['1', '0']).optional(),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  before: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
})

// GET ?workflowId&status&source&test=1|0&executionId&from&to&q&before&limit → { runs } for the run search.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const parsed = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { test, ...rest } = parsed.data
  try {
    return NextResponse.json({ runs: await searchRuns({ ...rest, ...(test ? { test: test === '1' } : {}) }) })
  } catch (e) {
    return failure(e)
  }
}
