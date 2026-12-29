import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { startStanding } from '@controller/lib/outreach/workflows/dnd-gate'
import { ROWS_MAX } from '@controller/lib/outreach/workflows/executions'
import { failure } from '../../workflows/_shared'

export const dynamic = 'force-dynamic'

const Body = z.object({ workflowId: z.string().uuid(), phones: z.array(z.string().trim().min(1).max(20)).max(ROWS_MAX) })

// POST { workflowId, phones } → { advertises, numbers: { [e164]: 'clear' | 'dnd' | 'unknown' | 'test' } }: whether a
// production start of the published workflow places an advertising call, and where each typed number stands for it.
// The numbers go in the body, not the URL.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(await startStanding(parsed.data.workflowId, parsed.data.phones))
  } catch (e) {
    return failure(e)
  }
}
