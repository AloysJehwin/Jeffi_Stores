import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { getInsights } from '@controller/lib/outreach/workflows/insights'
import { failure } from '../_shared'

export const dynamic = 'force-dynamic'

const Query = z.object({
  workflowId: z.string().uuid().optional(),
  days: z.coerce.number().int().refine(n => [7, 30, 90].includes(n), 'days must be 7, 30 or 90').optional(),
})

// GET ?workflowId&days=7|30|90 → { insights }: the daily series, totals, slowest nodes, common errors and the worker's health.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const sp = req.nextUrl.searchParams
  const parsed = Query.safeParse({ workflowId: sp.get('workflowId') || undefined, days: sp.get('days') || undefined })
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ insights: await getInsights({ workflowId: parsed.data.workflowId, days: parsed.data.days }) })
  } catch (e) {
    return failure(e)
  }
}
