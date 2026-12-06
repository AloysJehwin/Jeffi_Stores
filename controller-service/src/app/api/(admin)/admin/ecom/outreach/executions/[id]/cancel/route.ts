import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { cancelExecution } from '@controller/lib/outreach/workflows/executions'
import { failure, UUID, type IdCtx } from '../../../workflows/_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// POST → { execution }: cancels the open runs, marks it cancelled and stops its repeat. 409 when it is already over.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidExecutionId') }, { status: 400 })
  try {
    const execution = await cancelExecution(id, admin)
    return execution ? NextResponse.json({ execution }) : NextResponse.json({ error: 'The execution is not found or already over' }, { status: 409 })
  } catch (e) {
    return failure(e)
  }
}
