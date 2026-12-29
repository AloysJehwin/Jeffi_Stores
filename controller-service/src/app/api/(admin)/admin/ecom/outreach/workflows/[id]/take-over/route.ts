import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { takeOverApply, takeOverPreview } from '@controller/lib/outreach/workflows/take-over'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// GET → { template, summary, rev }: what taking over the template's current version would change in the draft.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  try {
    return NextResponse.json(await takeOverPreview(id))
  } catch (e) {
    return failure(e)
  }
}

// POST { rev? } → { workflow, validation, summary }: makes the draft from it. Publishing stays a separate step.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const body = (await req.json().catch(() => ({}))) as { rev?: unknown }
  const rev = typeof body?.rev === 'number' && Number.isInteger(body.rev) ? body.rev : undefined
  try {
    return NextResponse.json(await takeOverApply(id, admin, { rev }))
  } catch (e) {
    return failure(e)
  }
}
