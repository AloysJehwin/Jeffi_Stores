import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { createExecution, EXECUTION_STATUSES, ExecutionInputError, listExecutions, ROWS_MAX, type ExecutionStatus } from '@controller/lib/outreach/workflows/executions'
import { failure, UUID } from '../workflows/_shared'
import { DND_EVIDENCE } from '@controller/lib/outreach/dnd-checked'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// GET ?workflowId=&status=&limit=&before= → { executions } newest first (before = createdAt of the last row of the previous page).
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const q = req.nextUrl.searchParams
  const workflowId = q.get('workflowId')
  if (workflowId && !UUID.test(workflowId)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const status = q.get('status')
  if (status && !(EXECUTION_STATUSES as readonly string[]).includes(status)) return NextResponse.json({ error: await controllerApi('unknownStatus') }, { status: 400 })
  try {
    const executions = await listExecutions({ workflowId: workflowId || undefined, status: (status as ExecutionStatus) || undefined, before: q.get('before') || undefined, limit: Math.min(Number(q.get('limit')) || 50, 200) })
    return NextResponse.json({ executions })
  } catch (e) {
    return failure(e)
  }
}

const Body = z.object({
  workflowId: z.string().uuid(),
  mode: z.enum(['test', 'production']),
  source: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('rows'), rows: z.array(z.record(z.string(), z.unknown())).min(1).max(ROWS_MAX) }),
    z.object({ kind: z.literal('list'), listId: z.string().uuid(), mapping: z.record(z.string().max(40), z.string().max(120)).optional() }),
  ]),
  schedule: z.object({ at: z.string().trim().max(40).nullish(), repeat: z.enum(['daily', 'weekly']).nullish() }).optional(),
  dry: z.boolean().optional(),
  draft: z.boolean().optional(),
  dnd: z.array(z.object({ phone: z.string().trim().min(1).max(20), evidence: z.enum(DND_EVIDENCE) })).max(ROWS_MAX).optional(),
})

// POST { workflowId, mode: 'test' | 'production', dry?, draft?, source: { kind: 'rows', rows } | { kind: 'list', listId, mapping? }, schedule?: { at?, repeat? },
//   dnd?: { phone, evidence: 'consent' | 'checked' }[] } (a person's tick for a typed number not yet cleared for an advertising call)
// → 201 ExecutionRow (also under `execution`). A test takes 1 to 5 rows, `draft` runs the current draft; a list is production only.
// 400 { error, missing?, rows?: { row, missing, problems, error? }[] }; 409 { error, issues } when the draft does not validate.
// A test due now starts in the request; the rest start on the cron.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const execution = await createExecution(parsed.data, admin)
    return NextResponse.json({ ...execution, execution }, { status: 201 })
  } catch (e) {
    if (e instanceof ExecutionInputError) return NextResponse.json({ error: e.message, ...(e.missing ? { missing: e.missing } : {}), ...(e.rows ? { rows: e.rows } : {}) }, { status: 400 })
    return failure(e)
  }
}
