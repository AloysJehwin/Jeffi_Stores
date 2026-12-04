import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { searchRuns } from '@controller/lib/outreach/workflows/runs'
import { failure } from '../_shared'
import { RunFilterShape, toRunFilters } from './_filters'

export const dynamic = 'force-dynamic'

const Query = z.object({
  ...RunFilterShape,
  before: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
})

// GET ?workflowId&status&source&test=1|0&dry=1|0&executionId&from&to&q&node&failedNode&errorCode&error&tag&meta.<key>=<value>&before&limit → { runs } for the run search.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const raw = Object.fromEntries(req.nextUrl.searchParams)
  const parsed = Query.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ runs: await searchRuns(toRunFilters(parsed.data, raw)) })
  } catch (e) {
    return failure(e)
  }
}
