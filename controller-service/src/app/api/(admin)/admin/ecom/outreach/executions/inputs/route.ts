import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { executionInputs } from '@controller/lib/outreach/workflows/executions'
import { failure, UUID } from '../../workflows/_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// GET ?workflowId=&draft=1 → { inputs, subject, sample }: the fields a test or an execution of the workflow takes (its trigger's
// inputs), the phone input the run is about, and the pinned test rows. draft=1 reads the draft, else the published version.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const workflowId = req.nextUrl.searchParams.get('workflowId') ?? ''
  if (!UUID.test(workflowId)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const draft = ['1', 'true'].includes(req.nextUrl.searchParams.get('draft') ?? '')
  try {
    return NextResponse.json(await executionInputs(workflowId, draft))
  } catch (e) {
    return failure(e)
  }
}
