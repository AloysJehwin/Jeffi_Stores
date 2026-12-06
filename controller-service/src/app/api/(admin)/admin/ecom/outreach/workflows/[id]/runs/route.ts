import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { createExecution, ExecutionInputError, ROWS_MAX } from '@controller/lib/outreach/workflows/executions'
import { listRuns } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const STATUSES = ['running', 'waiting', 'completed', 'failed', 'cancelled'] as const

// GET ?status=&before= → { runs } newest first, phones masked.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const q = req.nextUrl.searchParams
  const status = q.get('status')
  if (status && !(STATUSES as readonly string[]).includes(status)) return NextResponse.json({ error: await controllerApi('unknownStatus') }, { status: 400 })
  try {
    const runs = await listRuns(id, { status: (status as (typeof STATUSES)[number]) || undefined, before: q.get('before') || undefined, limit: Math.min(Number(q.get('limit')) || 50, 200) })
    return NextResponse.json({ runs })
  } catch (e) {
    return failure(e)
  }
}

const Body = z.object({ rows: z.array(z.record(z.string(), z.unknown())).min(1).max(ROWS_MAX) })

// POST { rows } → 201 ExecutionRow: an alias of a production execution of typed rows (see /executions).
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const execution = await createExecution({ workflowId: id, mode: 'production', source: { kind: 'rows', rows: parsed.data.rows } }, admin)
    return NextResponse.json({ ...execution, execution }, { status: 201 })
  } catch (e) {
    if (e instanceof ExecutionInputError) return NextResponse.json({ error: e.message, ...(e.missing ? { missing: e.missing } : {}), ...(e.rows ? { rows: e.rows } : {}) }, { status: 400 })
    return failure(e)
  }
}
