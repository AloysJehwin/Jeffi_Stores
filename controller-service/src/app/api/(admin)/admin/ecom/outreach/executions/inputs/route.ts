import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { executionInputs } from '@controller/lib/outreach/workflows/executions'
import { failure, UUID } from '../../workflows/_shared'

export const dynamic = 'force-dynamic'

// GET ?workflowId= → { fields: { path, label, required, source }[], listColumns }: what every subject of an execution must carry,
// and the column names a list must cover for it.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const workflowId = req.nextUrl.searchParams.get('workflowId') ?? ''
  if (!UUID.test(workflowId)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  try {
    return NextResponse.json(await executionInputs(workflowId))
  } catch (e) {
    return failure(e)
  }
}
