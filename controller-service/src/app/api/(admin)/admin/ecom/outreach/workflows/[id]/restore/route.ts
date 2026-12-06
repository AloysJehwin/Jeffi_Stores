import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { restoreWorkflow } from '@controller/lib/outreach/workflows/store'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// POST → { workflow }: an archived workflow back in the list, paused (its cancelled runs stay cancelled).
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  try {
    return NextResponse.json({ workflow: await restoreWorkflow(id, admin) })
  } catch (e) {
    return failure(e)
  }
}
