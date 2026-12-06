import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { getWorkflow } from '@controller/lib/outreach/workflows/store'
import { resetTestNumber } from '@controller/lib/outreach/workflows/test-reset'
import { EraseRefusedError } from '@controller/lib/outreach/erase'
import { failure, UUID, type IdCtx } from '../../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const Body = z.object({ phone: z.string().trim().min(1).max(30) })

// POST { phone } → erases everything kept about a test number (workflow's or program's list): leads, runs, calls, Showcase, memory, suppression.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const out = await getWorkflow(id)
    if (!out) return NextResponse.json({ error: await controllerApi('workflowNotFound') }, { status: 404 })
    return NextResponse.json({ result: await resetTestNumber(parsed.data.phone, out.workflow.settings, admin.label) })
  } catch (e) {
    if (e instanceof EraseRefusedError) return NextResponse.json({ error: e.message }, { status: 409 })
    return failure(e)
  }
}
