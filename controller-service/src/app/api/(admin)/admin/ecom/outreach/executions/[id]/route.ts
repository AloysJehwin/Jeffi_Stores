import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { getExecution } from '@controller/lib/outreach/workflows/executions'
import { failure, UUID, type IdCtx } from '../../workflows/_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// GET → { execution, runs } with the execution's newest 200 runs, phones masked.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidExecutionId') }, { status: 400 })
  try {
    const out = await getExecution(id)
    return out ? NextResponse.json(out) : NextResponse.json({ error: 'Execution not found' }, { status: 404 })
  } catch (e) {
    return failure(e)
  }
}
