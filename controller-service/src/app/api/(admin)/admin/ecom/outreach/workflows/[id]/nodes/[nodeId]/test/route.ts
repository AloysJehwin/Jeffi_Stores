import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { testStep } from '@controller/lib/outreach/workflows/dry-run'
import { failure, UUID } from '../../../../_shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
type Ctx = { params: Promise<{ id: string; nodeId: string }> }

const Obj = z.record(z.string(), z.unknown())
const Body = z.object({ runId: z.string().uuid().optional(), input: Obj.optional(), scope: z.object({ trigger: Obj.optional(), vars: Obj.optional(), nodes: Obj.optional() }).optional() })

// POST { runId?, input?, scope?: { trigger, vars, nodes } } → { port, output, logs } (+ `error`, `wait` or `unavailable` when the node failed, would wait, or can't be tested alone).
// Runs one node of the DRAFT in dry mode against the picked run's context (or the input and scope given; no run: the sample row), without creating or changing any run. Channel nodes and non-GET
// http.request send nothing; AI nodes really run (billed) unless the node's config has skipAiInDryRun.
export async function POST(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id, nodeId } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  if (!nodeId || nodeId.length > 64) return NextResponse.json({ error: 'Invalid node id' }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const r = await testStep({ workflowId: id, nodeId, runId: parsed.data.runId ?? null, input: parsed.data.input, scope: parsed.data.scope })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    const { ok: _ok, ...rest } = r
    return NextResponse.json(rest)
  } catch (e) {
    return failure(e)
  }
}
