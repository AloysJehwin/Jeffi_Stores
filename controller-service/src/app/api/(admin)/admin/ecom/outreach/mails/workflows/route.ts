import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { firstIssue, outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { WRITE_MAX } from '@controller/lib/outreach/mail/model'
import { MailsError } from '@controller/lib/outreach/mail/threads'
import { mailWorkflows, writeToShops } from '@controller/lib/outreach/mail/write'
import { ExecutionInputError } from '@controller/lib/outreach/workflows/executions'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const StartSchema = z.object({ workflowId: z.string().uuid(), shopIds: z.array(z.string().uuid()).min(1).max(WRITE_MAX) })

// GET → { workflows }: the published ones that write to businesses.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ workflows: await mailWorkflows() })
  } catch (e) {
    return serverError(e)
  }
}

// POST { workflowId, shopIds } → { started, left }: starts one for shops of the list. It writes drafts; nothing is sent.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = StartSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(await writeToShops(parsed.data.workflowId, parsed.data.shopIds, admin), { status: 201 })
  } catch (e) {
    if (e instanceof MailsError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    if (e instanceof ExecutionInputError) return NextResponse.json({ error: e.message }, { status: 400 })
    return serverError(e)
  }
}
