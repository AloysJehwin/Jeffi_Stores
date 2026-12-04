import { NextRequest, NextResponse } from 'next/server'
import { triggerNode } from '@controller/lib/outreach/workflows/graph'
import { verifyWebhookToken } from '@controller/lib/outreach/workflows/store'
import { captureSample, getListenState, MAX_BODY_BYTES, pickHeaders, readCappedBody, verifySignature } from '@controller/lib/outreach/workflows/webhooks'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The webhook's test URL. "Listen for a test call" in the trigger's inspector opens a 2-minute window; one POST here in that
// window (same x-workflow-token and signature as the real URL) is kept as the trigger's sample instead of starting a run.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return json({ error: 'Not found' }, 404)
  if (!(await verifyWebhookToken(id, request.headers.get('x-workflow-token') ?? ''))) return json({ error: 'Unauthorized' }, 401)
  const state = await getListenState(id)
  const trigger = state ? triggerNode(state.graph) : null
  if (!state || trigger?.type !== 'trigger.webhook') return json({ error: 'Not found' }, 404)
  if (!state.listening) return json({ error: 'Not listening: click "Listen for a test call" in the workflow editor first' }, 409)

  const raw = await readCappedBody(request)
  if (raw === null) return json({ error: `The body is over ${MAX_BODY_BYTES / 1024} KB` }, 413)
  const secretName = typeof trigger.config?.secretName === 'string' ? trigger.config.secretName.trim() : ''
  if (secretName) {
    const header = typeof trigger.config?.signatureHeader === 'string' && trigger.config.signatureHeader.trim() ? trigger.config.signatureHeader.trim() : 'x-signature'
    if (!verifySignature(secretName, request.headers.get(header), raw)) return json({ error: 'Bad signature' }, 401)
  }
  let body: unknown
  try {
    body = raw.trim() ? JSON.parse(raw) : {}
  } catch {
    return json({ error: 'Send a JSON body' }, 400)
  }
  const captured = await captureSample(id, { body, headers: pickHeaders(request.headers) })
  if (!captured) return json({ error: 'Not listening' }, 409)
  return json({ captured: true })
}
