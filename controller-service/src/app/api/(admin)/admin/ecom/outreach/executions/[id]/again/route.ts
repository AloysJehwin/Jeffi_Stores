import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { againExecution, ExecutionInputError } from '@controller/lib/outreach/workflows/executions'
import { failure, UUID, type IdCtx } from '../../../workflows/_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// POST → 201 { execution }: a new execution with the same workflow, mode, dry and subjects (stored rows or list), due now, no repeat.
// 400 { error, missing?, rows? } when the subjects no longer pass; 404 when the execution is not found.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidExecutionId') }, { status: 400 })
  try {
    return NextResponse.json({ execution: await againExecution(id, admin) }, { status: 201 })
  } catch (e) {
    if (e instanceof ExecutionInputError) return NextResponse.json({ error: e.message, ...(e.missing ? { missing: e.missing } : {}), ...(e.rows ? { rows: e.rows } : {}) }, { status: 400 })
    return failure(e)
  }
}
