import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { executeInEditor, ManualRunError } from '@controller/lib/outreach/workflows/items/manual'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import type { RunData } from '@controller/lib/outreach/workflows/items/types'
import { failure, UUID } from '../../../_shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 300
type Ctx = { params: Promise<{ id: string }> }

const Graph = z.object({ nodes: z.array(z.record(z.string(), z.unknown())).max(500), edges: z.array(z.record(z.string(), z.unknown())).max(2000) }).passthrough()
const Body = z.object({ graph: Graph, mode: z.enum(['workflow', 'step']), nodeId: z.string().max(64).nullish(), runData: z.record(z.string(), z.array(z.unknown())).nullish(), dry: z.boolean().optional(), chat: z.object({ sessionId: z.string().min(1).max(200), chatInput: z.string().max(20_000) }).nullish() })

// POST ExecuteRequest → ExecuteResponse (items/api-types.ts): runs the editor's graph of an items workflow in this process, dry
// unless `dry` is false (then channel nodes reach test numbers only). Creates no run.
export async function POST(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  const raw = await req.text()
  if (raw.length > 8 * 1024 * 1024) return NextResponse.json({ error: 'The request is over 8 MB' }, { status: 413 })
  let body: unknown
  try {
    body = JSON.parse(raw || '{}')
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const parsed = Body.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const d = parsed.data
    const r = await executeInEditor(id, { graph: d.graph as unknown as WorkflowGraph, mode: d.mode, nodeId: d.nodeId ?? null, runData: (d.runData ?? null) as RunData | null, dry: d.dry, chat: d.chat ?? null })
    return NextResponse.json(r)
  } catch (e) {
    if (e instanceof ManualRunError) return NextResponse.json({ error: e.message }, { status: e.status })
    return failure(e)
  }
}
