import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { outreachPool } from '@controller/lib/outreach/db'
import { listRunLogs } from '@controller/lib/outreach/workflows/run-log'
import { failure, UUID } from '../../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ runId: string }> }

const Query = z.object({ after: z.string().regex(/^\d{1,19}$/, 'Invalid log id').optional(), limit: z.coerce.number().int().min(1).max(1000).optional() })

// GET ?after=<log id>&limit → { logs } of the run, oldest first.
export async function GET(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  const parsed = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const found = await outreachPool().query('SELECT 1 FROM workflow_runs WHERE id = $1', [runId])
    if (!found.rows[0]) return NextResponse.json({ error: await controllerApi('runNotFound') }, { status: 404 })
    return NextResponse.json({ logs: await listRunLogs(runId, { afterId: parsed.data.after, limit: parsed.data.limit }) })
  } catch (e) {
    return failure(e)
  }
}
