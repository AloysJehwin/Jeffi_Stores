// Handler behind the n8n-style Webhook node addresses (app/api/(public)/webhooks/outreach-workflows/w and w-test).
// <root>/w/<path> runs the active workflow whose Webhook trigger has that method and path; <root>/w-test/<path> hands the call
// to the editor that is listening for a test event (kept as the trigger's sample, nothing runs). Authentication is the node's:
// none, Basic, Header or JWT through a connection. Body capped at 256 KB.

import { NextRequest, NextResponse } from 'next/server'
import { startRun } from '../runs'
import { WorkflowError } from '../store'
import type { WorkflowNode } from '../types'
import { captureSample, MAX_BODY_BYTES, readCappedBody, safeResponseHeaders, waitForAnswer, webhookPathUrl } from '../webhooks'
import { checkWebhookAuth, cleanPath, corsHeaders, findListeningDraft, findWebhookTarget, lastNodeAnswer, parseBody, refuseCaller, webhookItem } from './webhook-trigger'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers })

function send(node: WorkflowNode, status: number, body: unknown, headers: Record<string, string>, cors: Record<string, string>): NextResponse {
  const o = (node.config?.options ?? {}) as Record<string, unknown>
  const empty = body == null || o.noResponseBody === true || [204, 205, 304].includes(status)
  const type = typeof o.responseContentType === 'string' && o.responseContentType.trim() ? o.responseContentType.trim() : typeof body === 'object' ? 'application/json' : 'text/plain; charset=utf-8'
  const extra = safeResponseHeaders(((o.responseHeaders as { entries?: { name: string; value: string }[] } | undefined)?.entries ?? []).reduce<Record<string, string>>((m, e) => (e?.name ? { ...m, [e.name]: String(e.value ?? '') } : m), {}))
  const text = empty ? null : typeof body === 'object' ? JSON.stringify(body) : String(body)
  return new NextResponse(text, { status, headers: { ...cors, ...extra, ...(empty ? {} : { 'content-type': type }), ...headers } })
}

export async function handleWebhookPath(request: NextRequest, segments: string[]): Promise<NextResponse> {
  const [mode, ...rest] = segments
  const test = mode === 'w-test'
  const path = cleanPath(rest.join('/'))
  const method = request.method.toUpperCase()
  if (!path) return json({ code: 404, message: 'The requested webhook is not registered.' }, 404)

  const found = test ? await findListeningDraft(method, path) : await findWebhookTarget(method, path)
  if (!found) {
    const hint = test ? 'Click "Listen for test event" in the workflow editor, then call this address again.' : 'Activate the workflow that has this Webhook node.'
    return json({ code: 404, message: `The requested webhook "${method} ${path}" is not registered.`, hint }, 404)
  }
  const node = found.node
  const cors = corsHeaders(node, request.headers.get('origin'))
  const refused = refuseCaller(node, request.headers)
  if (refused) return json({ message: refused.message }, refused.status, cors)
  const auth = await checkWebhookAuth(node, request.headers)
  if (!auth.ok) return json({ message: auth.message }, auth.status, { ...cors, ...(auth.challenge ? { 'www-authenticate': auth.challenge } : {}) })

  const raw = method === 'GET' || method === 'HEAD' ? '' : await readCappedBody(request)
  if (raw === null) return json({ message: `The body is over ${MAX_BODY_BYTES / 1024} KB` }, 413, cors)
  const rawBody = (node.config?.options as Record<string, unknown> | undefined)?.rawBody === true
  const body = parseBody(raw, request.headers.get('content-type') ?? '', rawBody)
  const item = webhookItem({ headers: request.headers, query: request.nextUrl.searchParams, params: found.params, body, webhookUrl: webhookPathUrl(String(node.config?.path ?? path), test), test })

  if (test) {
    const ok = await captureSample(found.workflowId, { body: item, headers: {}, nodeId: node.id })
    if (!ok) return json({ message: 'The editor stopped listening' }, 409, cors)
    return json({ message: 'Workflow was started' }, 200, cors)
  }

  const responseMode = String(node.config?.responseMode ?? 'onReceived')
  const code = Number(node.config?.responseCode) || 200
  try {
    const r = await startRun({ workflowId: (found as { workflowId: string }).workflowId, subject: { type: 'none' }, source: 'webhook', startNodeId: node.id, triggerData: item })
    if ('skipped' in r) return json({ message: `The workflow could not start (${r.skipped})` }, r.skipped === 'not_active' || r.skipped === 'not_found' ? 404 : 409, cors)
    if (responseMode === 'onReceived') return send(node, code, { message: 'Workflow was started' }, {}, cors)
    const { answer, settled } = await waitForAnswer(r.run.id)
    if (responseMode === 'responseNode') {
      if (answer?.respond) return send(node, answer.respond.status, answer.respond.body, answer.respond.headers, cors)
      if (settled && answer?.status === 'failed') return json({ message: 'Error in workflow' }, 500, cors)
      if (settled) return json({ message: 'No Respond to Webhook node ran' }, 500, cors)
      return json({ message: 'Workflow is still running', runId: r.run.id }, 202, cors)
    }
    if (!settled) return json({ message: 'Workflow is still running', runId: r.run.id }, 202, cors)
    if (answer?.status === 'failed') return json({ message: 'Error in workflow' }, 500, cors)
    const out = lastNodeAnswer(node, answer?.result ?? [])
    return send(node, code, out.empty ? null : out.body, {}, cors)
  } catch (e) {
    if (e instanceof WorkflowError) return json({ message: e.message }, e.status, cors)
    console.error('[workflow] webhook path call failed:', (e as Error)?.message)
    return json({ message: 'Could not start the workflow' }, 500, cors)
  }
}

export function webhookPreflight(request: NextRequest): NextResponse {
  return new NextResponse(null, { status: 204, headers: { 'access-control-allow-origin': request.headers.get('origin') ?? '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,HEAD', 'access-control-allow-headers': request.headers.get('access-control-request-headers') ?? '*' } })
}
