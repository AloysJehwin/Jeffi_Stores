import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { nodePorts, nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { advanceRun } from '@controller/lib/outreach/workflows/engine'
import { getRun } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID } from '../../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ runId: string }> }

/** The waiting node of a dry run, or why there is none. */
async function waiting(runId: string) {
  const found = await getRun(runId)
  if (!found) return { status: 404, error: 'Run not found' } as const
  const { run } = found
  if (!run.is_dry) return { status: 409, error: 'Only a dry run can be simulated' } as const
  if (run.status !== 'waiting' || !run.wait) return { status: 409, error: 'This run is not waiting' } as const
  const node = found.workflow?.graph.nodes.find(n => n.id === run.wait!.nodeId)
  if (!node) return { status: 409, error: "The waiting node is not in this run's version" } as const
  return { run, node } as const
}

// GET → { nodeId, nodeType, label, event, ports } for a waiting dry run: the exits a simulation can take.
export async function GET(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  try {
    const w = await waiting(runId)
    if ('error' in w) return NextResponse.json({ error: w.error }, { status: w.status })
    return NextResponse.json({ nodeId: w.node.id, nodeType: w.node.type, label: w.node.label || nodeSpec(w.node.type)?.label || w.node.type, event: w.run.wait!.event, ports: nodePorts(w.node) })
  } catch (e) {
    return failure(e)
  }
}

const Body = z.object({ nodeId: z.string().min(1).max(64), port: z.string().min(1).max(80), payload: z.record(z.string(), z.unknown()).optional() })

// POST { nodeId, port, payload? } → resumes the dry run's waiting node by that exit, as if its event had come (the payload is merged into the node's output: { text }
// for a reply, whatever the next steps read). It goes through advanceRun like a real event; nothing here writes a run row.
export async function POST(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { nodeId, port, payload } = parsed.data
  try {
    const w = await waiting(runId)
    if ('error' in w) return NextResponse.json({ error: w.error }, { status: w.status })
    if (w.node.id !== nodeId) return NextResponse.json({ error: 'This run is not waiting at that node' }, { status: 409 })
    if (!nodePorts(w.node).includes(port)) return NextResponse.json({ error: 'That is not an exit of the node' }, { status: 400 })
    const output = { simulated: true, ...(w.node.type === 'whatsapp.buttons' && port !== 'timeout' ? { button: port } : {}), ...(payload ?? {}) }
    const r = await advanceRun(runId, { port, output }, nodeId)
    if (!r) return NextResponse.json({ error: 'The run is busy or no longer waiting; try again' }, { status: 409 })
    return NextResponse.json({ ok: true, status: r.status })
  } catch (e) {
    return failure(e)
  }
}
