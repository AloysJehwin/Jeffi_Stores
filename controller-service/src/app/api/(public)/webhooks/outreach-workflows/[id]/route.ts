import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { triggerNode } from '@controller/lib/outreach/workflows/graph'
import { startRun, upsertWorkflowContact } from '@controller/lib/outreach/workflows/runs'
import { getVersion, getWorkflowRow, verifyWebhookToken, WorkflowError } from '@controller/lib/outreach/workflows/store'
import { templatePaths } from '@controller/lib/outreach/workflows/template'
import { bodyHash, findIdempotentRun, isPlainObject, MAX_BODY_BYTES, readCappedBody, readPath, verifySignature, waitForAnswer } from '@controller/lib/outreach/workflows/webhooks'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// A workflow's trigger.webhook URL (n8n, Zapier, a form): POST JSON with the workflow's secret in x-workflow-token. The whole
// body is {{trigger.data}}; a phone at the trigger's `phonePath` makes the run about that contact, else the run has none.
// The older shape { phone, name?, businessName?, data? } still works when no path is set (data is {{trigger.data}}).
// Body capped at 256 KB (413); an Idempotency-Key header makes a retry answer the first run (422 for another body); an
// optional HMAC-SHA256 signature (secret named in the trigger); `when finished` answers with the run or its webhook.respond.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const phoneSchema = z.string().trim().min(5).max(24)
const nameSchema = z.string().trim().max(120)
const businessSchema = z.string().trim().max(160)

const SKIPPED: Record<string, number> = { not_found: 404, not_active: 404, not_published: 404, no_trigger: 404, opted_out: 422, wrong_audience: 422 }

const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return json({ error: 'Not found' }, 404)
  const wf = await getWorkflowRow(id)
  if (!wf) return json({ error: 'Not found' }, 404)
  if (!(await verifyWebhookToken(id, request.headers.get('x-workflow-token') ?? ''))) return json({ error: 'Unauthorized' }, 401)
  if (wf.status !== 'active' || !wf.current_version_id) return json({ error: 'Not found' }, 404)
  const version = await getVersion(wf.current_version_id)
  const graph = version?.graph ?? { nodes: [], edges: [] }
  const trigger = triggerNode(graph)
  if (trigger?.type !== 'trigger.webhook') return json({ error: 'Not found' }, 404)
  const cfg = trigger.config ?? {}

  const raw = await readCappedBody(request)
  if (raw === null) return json({ error: `The body is over ${MAX_BODY_BYTES / 1024} KB` }, 413)
  const secretName = typeof cfg.secretName === 'string' ? cfg.secretName.trim() : ''
  if (secretName) {
    const header = typeof cfg.signatureHeader === 'string' && cfg.signatureHeader.trim() ? cfg.signatureHeader.trim() : 'x-signature'
    if (!verifySignature(secretName, request.headers.get(header), raw)) return json({ error: 'Bad signature' }, 401)
  }
  let body: unknown
  try {
    body = raw.trim() ? JSON.parse(raw) : {}
  } catch {
    return json({ error: 'Send a JSON body' }, 400)
  }
  if (!isPlainObject(body)) return json({ error: 'Send a JSON object' }, 400)

  const idemRaw = request.headers.get('idempotency-key')
  const idem = idemRaw?.trim() || null
  if (idem && idem.length > 200) return json({ error: 'Idempotency-Key is too long' }, 400)
  const hash = bodyHash(raw)
  const answerFor = async (): Promise<NextResponse | null> => {
    if (!idem) return null
    const prior = await findIdempotentRun(wf.id, idem)
    if (!prior) return null
    if (prior.bodyHash !== hash) return json({ error: 'That Idempotency-Key was used with a different body' }, 422)
    return json({ runId: prior.id, duplicate: true })
  }
  const repeat = await answerFor()
  if (repeat) return repeat

  // Contact and data: a phone path makes it a contact run and the whole body the data; none set reads the older shape.
  const phonePath = typeof cfg.phonePath === 'string' ? cfg.phonePath.trim() : ''
  const legacy = !phonePath && typeof body.phone === 'string'
  let data: Record<string, unknown>
  let phone: string | undefined
  let name: string | undefined
  let businessName: string | undefined
  if (legacy) {
    const parsed = z.object({ phone: phoneSchema, name: nameSchema.optional(), businessName: businessSchema.optional(), data: z.record(z.string(), z.unknown()).optional() }).safeParse(body)
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? 'Invalid body', field: parsed.error.issues[0]?.path.join('.') }, 400)
    ;({ phone, name, businessName } = parsed.data)
    data = parsed.data.data ?? {}
  } else {
    data = body
    const at = phonePath ? readPath(body, phonePath) : undefined
    if (at != null && at !== '') {
      const p = phoneSchema.safeParse(typeof at === 'number' ? String(at) : at)
      if (!p.success) return json({ error: 'The phone in the body is not a valid number', field: phonePath }, 400)
      phone = p.data
      name = nameSchema.safeParse(body.name).data
      businessName = businessSchema.safeParse(body.businessName).data
    }
  }
  // The same data a test run must carry: every {{trigger.data.<key>}} the graph reads (else it renders empty).
  const reads = new Set([...templatePaths(graph.nodes.map(n => n.config))].filter(p => p.startsWith('trigger.data.')).map(p => p.split('.')[2]).filter(Boolean))
  const missing = [...reads].filter(k => data[k] == null || data[k] === '')
  if (missing.length) return json({ error: `data is missing what the workflow reads: ${missing.join(', ')}`, missing }, 400)

  try {
    const subject = phone ? { type: 'contact' as const, id: (await upsertWorkflowContact(wf.audience ?? 'lead', { phone, name, businessName })).id } : { type: 'none' as const, id: null }
    const r = await startRun({
      workflowId: wf.id,
      subject,
      source: 'webhook',
      ...(idem ? { sourceRef: `idem:${idem}` } : {}),
      triggerData: idem ? { ...data, _bodyHash: hash } : data,
    })
    if ('skipped' in r) {
      // Two calls with one key at once: the second finds the first's run.
      if (r.skipped === 'duplicate_or_open') {
        const again = await answerFor()
        if (again) return again
      }
      return json({ error: r.skipped }, SKIPPED[r.skipped] ?? 409)
    }
    if (cfg.responseMode === 'when_finished') {
      const { answer, settled } = await waitForAnswer(r.run.id)
      if (settled && answer?.respond) {
        const { status, headers, body: out } = answer.respond
        const empty = out == null || [204, 205, 304].includes(status)
        const sendsJson = typeof out === 'object'
        return new NextResponse(empty ? null : sendsJson ? JSON.stringify(out) : String(out), { status, headers: { ...(empty ? {} : { 'content-type': sendsJson ? 'application/json' : 'text/plain; charset=utf-8' }), ...headers } })
      }
      if (settled && answer) return json({ runId: r.run.id, status: answer.status, outcome: answer.outcome })
      return json({ runId: r.run.id, status: answer?.status ?? 'running' }, 202)
    }
    return json({ runId: r.run.id })
  } catch (e) {
    if (e instanceof WorkflowError) return json({ error: e.message }, e.status)
    console.error('[workflow] webhook failed:', (e as Error)?.message)
    return json({ error: 'Could not start the run' }, 500)
  }
}
