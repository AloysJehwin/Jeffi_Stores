import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { cancelRun, getRun } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ runId: string }> }

// GET → { run, steps, contact } (phone masked) for the run view.
export async function GET(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  try {
    const out = await getRun(runId)
    return out ? NextResponse.json(out) : NextResponse.json({ error: await controllerApi('runNotFound') }, { status: 404 })
  } catch (e) {
    return failure(e)
  }
}

// Cancels an open run.
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  try {
    await cancelRun(runId, admin)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return failure(e)
  }
}
