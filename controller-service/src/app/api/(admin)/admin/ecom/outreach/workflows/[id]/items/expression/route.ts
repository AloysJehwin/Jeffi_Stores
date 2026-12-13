import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { previewExpression } from '@controller/lib/outreach/workflows/items/manual'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import type { RunData } from '@controller/lib/outreach/workflows/items/types'
import { failure, UUID } from '../../../_shared'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

const Graph = z.object({ nodes: z.array(z.record(z.string(), z.unknown())).max(500), edges: z.array(z.record(z.string(), z.unknown())).max(2000) }).passthrough()
const Body = z.object({ graph: Graph, nodeId: z.string().max(64), expression: z.string().max(20_000), itemIndex: z.number().int().min(0).optional(), runData: z.record(z.string(), z.array(z.unknown())).nullish() })

// POST ExpressionRequest → ExpressionResponse (items/api-types.ts): the editor's live preview of one expression.
export async function POST(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'read')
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
    return NextResponse.json(await previewExpression(id, { graph: d.graph as unknown as WorkflowGraph, nodeId: d.nodeId, expression: d.expression, itemIndex: d.itemIndex, runData: (d.runData ?? null) as RunData | null }))
  } catch (e) {
    return failure(e)
  }
}
