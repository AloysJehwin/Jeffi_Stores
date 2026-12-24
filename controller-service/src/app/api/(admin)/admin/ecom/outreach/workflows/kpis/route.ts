import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { getOutreachKpis } from '@controller/lib/outreach/kpis/report'
import { failure } from '../_shared'

export const dynamic = 'force-dynamic'

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dates are YYYY-MM-DD')
const Query = z.object({
  from: DAY.optional(),
  to: DAY.optional(),
  workflowId: z.string().uuid().optional(),
  versionId: z.string().uuid().optional(),
  program: z.string().trim().min(1).max(80).optional(),
  agentRef: z.string().trim().min(1).max(200).optional(),
  owner: z.string().trim().min(1).max(200).optional(),
})

// GET ?from&to&workflowId&versionId&program&agentRef&owner → { kpis }: calls, channels and runs for the period against the one before.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const sp = req.nextUrl.searchParams
  const parsed = Query.safeParse(Object.fromEntries(Object.keys(Query.shape).map(k => [k, sp.get(k) || undefined])))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ kpis: await getOutreachKpis(parsed.data) })
  } catch (e) {
    return failure(e)
  }
}
