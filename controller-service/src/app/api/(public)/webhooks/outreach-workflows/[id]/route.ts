import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { triggerNode } from '@controller/lib/outreach/workflows/graph'
import { startRun, upsertWorkflowContact } from '@controller/lib/outreach/workflows/runs'
import { getVersion, getWorkflowRow, verifyWebhookToken, WorkflowError } from '@controller/lib/outreach/workflows/store'
import { templatePaths } from '@controller/lib/outreach/workflows/template'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// A workflow's trigger.webhook URL (n8n, Zapier, a form): POST { phone, name?, businessName?, data? } with the
// workflow's secret in x-workflow-token. Starts one run for that number; `data` is {{trigger.data.*}} in the graph.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const body = z.object({
  phone: z.string().trim().min(5).max(24),
  name: z.string().trim().max(120).optional(),
  businessName: z.string().trim().max(160).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
})

const SKIPPED: Record<string, number> = { not_found: 404, not_active: 404, not_published: 404, no_trigger: 404, opted_out: 422, wrong_audience: 422 }

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const wf = await getWorkflowRow(id)
  if (!wf) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!(await verifyWebhookToken(id, request.headers.get('x-workflow-token') ?? ''))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (wf.status !== 'active' || !wf.current_version_id) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const version = await getVersion(wf.current_version_id)
  const graph = version?.graph ?? { nodes: [], edges: [] }
  if (triggerNode(graph)?.type !== 'trigger.webhook') return NextResponse.json({ error: 'Not found' }, { status: 404 })

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Send a JSON body' }, { status: 400 })
  }
  const parsed = body.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid body', field: parsed.error.issues[0]?.path.join('.') }, { status: 400 })
  const { phone, name, businessName, data } = parsed.data
  // The same data a test run must carry: every {{trigger.data.<key>}} the graph reads (else it renders empty).
  const reads = new Set([...templatePaths(graph.nodes.map(n => n.config))].filter(p => p.startsWith('trigger.data.')).map(p => p.split('.')[2]).filter(Boolean))
  const missing = [...reads].filter(k => data?.[k] == null || data[k] === '')
  if (missing.length) return NextResponse.json({ error: `data is missing what the workflow reads: ${missing.join(', ')}`, missing }, { status: 400 })

  try {
    const contact = await upsertWorkflowContact(wf.audience ?? 'lead', { phone, name, businessName })
    const r = await startRun({ workflowId: wf.id, subject: { type: 'contact', id: contact.id }, source: 'webhook', triggerData: data ?? {} })
    if ('skipped' in r) return NextResponse.json({ error: r.skipped }, { status: SKIPPED[r.skipped] ?? 409 })
    return NextResponse.json({ runId: r.run.id })
  } catch (e) {
    if (e instanceof WorkflowError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('[workflow] webhook failed:', (e as Error)?.message)
    return NextResponse.json({ error: 'Could not start the run' }, { status: 500 })
  }
}
