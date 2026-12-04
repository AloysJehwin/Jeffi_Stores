import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { getRunExtras } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID } from '../../../_shared'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ runId: string }> }

// GET → { annotation, meta, events, branches } for the run page: the annotation, saved meta, inbox events (phones masked) and parallel branches.
export async function GET(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: 'Invalid run id' }, { status: 400 })
  try {
    const out = await getRunExtras(runId)
    return out ? NextResponse.json(out) : NextResponse.json({ error: 'Run not found' }, { status: 404 })
  } catch (e) {
    return failure(e)
  }
}
