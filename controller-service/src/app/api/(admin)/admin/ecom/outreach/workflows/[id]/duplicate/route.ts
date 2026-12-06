import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { duplicateWorkflow } from '@controller/lib/outreach/workflows/portable'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// POST → { workflow } 201: a new draft (new slug, "(copy)" name) with the same graph and settings.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  try {
    return NextResponse.json({ workflow: await duplicateWorkflow(id, admin) }, { status: 201 })
  } catch (e) {
    return failure(e)
  }
}
