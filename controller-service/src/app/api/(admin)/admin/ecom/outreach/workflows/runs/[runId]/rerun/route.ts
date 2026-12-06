import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { rerunRun } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID } from '../../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ runId: string }> }

const Body = z.object({ fromNodeId: z.string().min(1).max(64).optional(), version: z.enum(['original', 'latest']).optional() })

// POST { fromNodeId?, version? } → 201 { run }: re-runs a finished run (from a node, on its original or the latest version); 422 when it could not start.
export async function POST(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const out = await rerunRun(runId, admin, parsed.data)
    if ('run' in out) return NextResponse.json({ run: out.run }, { status: 201 })
    return NextResponse.json({ error: `Could not start the re-run: ${out.skipped}`, reason: out.skipped }, { status: 422 })
  } catch (e) {
    return failure(e)
  }
}
