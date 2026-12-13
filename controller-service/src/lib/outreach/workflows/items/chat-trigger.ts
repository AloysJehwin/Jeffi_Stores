// n8n's Chat Trigger (core.chatTrigger), public side: <root>/chat/<workflowId>/<nodeId> answers while the workflow is active and
// the node is public. GET is the hosted chat page (Hosted Chat mode); POST { action, sessionId, chatInput } starts a run with
// that message and answers with the last node's first item (or a Respond to Webhook node's answer), as n8n's chat widget
// expects. The editor's own chat runs the draft through items/execute instead (manual.ts).

import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { outreachPool } from '../../db'
import { startRun } from '../runs'
import { WorkflowError } from '../store'
import type { WorkflowGraph, WorkflowNode } from '../types'
import { isPlainObject, MAX_BODY_BYTES, readCappedBody, waitForAnswer } from '../webhooks'
import { corsHeaders } from './webhook-trigger'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NODE_ID = /^[A-Za-z0-9_-]{1,64}$/
const MAX_INPUT = 20_000

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } })
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const opts = (n: WorkflowNode): Record<string, unknown> => (isPlainObject(n.config?.options) ? (n.config.options as Record<string, unknown>) : {})
const text = (v: unknown, dflt: string) => (typeof v === 'string' && v.trim() ? v : dflt)

/** The public Chat Trigger node of an active items workflow, or null. */
export async function findChatTarget(workflowId: string, nodeId: string): Promise<{ workflowId: string; node: WorkflowNode } | null> {
  if (!UUID.test(workflowId) || !NODE_ID.test(nodeId)) return null
  const r = await outreachPool().query(
    `SELECT v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
      WHERE w.id = $1 AND w.status = 'active' AND w.archived_at IS NULL AND w.scope = 'outreach' AND v.graph->>'engine' = 'items'`,
    [workflowId]
  )
  const graph = r.rows[0]?.graph as WorkflowGraph | undefined
  const node = graph?.nodes.find(n => n.id === nodeId && n.type === 'core.chatTrigger' && !n.disabled)
  return node && node.config?.public === true ? { workflowId, node } : null
}

/** The reply a finished run gives the chat: the first item's json (the widget shows its output, text or message). */
export function chatAnswer(items: Record<string, unknown>[]): Record<string, unknown> {
  const first = items[0]
  return isPlainObject(first) ? (first as Record<string, unknown>) : {}
}

/** The hosted chat page. Its one script carries a nonce; the CSS a user adds cannot close the style element. */
export function renderChatPage(node: WorkflowNode, nonce: string): string {
  const o = opts(node)
  const cfg = {
    initial: String(node.config?.initialMessages ?? '').split('\n').map(s => s.trim()).filter(Boolean),
    placeholder: text(o.inputPlaceholder, 'Type your question..'),
    welcome: o.showWelcomeScreen === true,
  }
  const css = String(o.customCss ?? '').replace(/</g, '\\3c ')
  const data = JSON.stringify(cfg).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(text(o.title, 'Chat'))}</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f5f8;color:#1f2330;height:100vh;display:flex;justify-content:center}
.chat{display:flex;flex-direction:column;width:100%;max-width:720px;height:100%;background:#fff;border-left:1px solid #e4e6ec;border-right:1px solid #e4e6ec}
header{padding:20px 24px;background:#2b2f3a;color:#fff}header h1{margin:0;font-size:20px;font-weight:600}header p{margin:4px 0 0;font-size:14px;color:#c9ccd6}
.list{flex:1;overflow-y:auto;padding:20px 24px;display:flex;flex-direction:column;gap:10px}
.msg{max-width:80%;padding:10px 14px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word}
.bot{align-self:flex-start;background:#eef0f5}.user{align-self:flex-end;background:#5b5bd6;color:#fff}.error{align-self:flex-start;background:#fdecec;color:#a32020}
.typing{align-self:flex-start;color:#7a7f8c;font-size:13px}
form{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #e4e6ec}
textarea{flex:1;resize:none;height:44px;padding:11px 12px;border:1px solid #d5d8e0;border-radius:8px;font:inherit}
button{height:44px;padding:0 18px;border:0;border-radius:8px;background:#5b5bd6;color:#fff;font:inherit;font-weight:600;cursor:pointer}button:disabled{opacity:.5;cursor:default}
.welcome{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px}
[hidden]{display:none!important}
${css}
</style></head><body>
<main class="chat">
<header><h1>${esc(text(o.title, 'Hi there!'))}</h1><p>${esc(text(o.subtitle, 'Start a chat. We are here to help you.'))}</p></header>
<section class="welcome" id="welcome" hidden><button type="button" id="start">${esc(text(o.getStarted, 'New Conversation'))}</button></section>
<section class="list" id="list" aria-live="polite"></section>
<form id="form"><textarea id="input" rows="1" aria-label="Message"></textarea><button id="send" type="submit">Send</button></form>
</main>
<script type="application/json" id="cfg">${data}</script>
<script nonce="${nonce}">
(function () {
  var cfg = JSON.parse(document.getElementById('cfg').textContent)
  var list = document.getElementById('list'), form = document.getElementById('form'), input = document.getElementById('input'), send = document.getElementById('send')
  var key = 'chat:' + location.pathname, sid = sessionStorage.getItem(key)
  if (!sid) { sid = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)); sessionStorage.setItem(key, sid) }
  input.placeholder = cfg.placeholder
  function add(role, t) { var d = document.createElement('div'); d.className = 'msg ' + role; d.textContent = t; list.appendChild(d); list.scrollTop = list.scrollHeight; return d }
  function reply(d) { if (!d || typeof d !== 'object') return String(d == null ? '' : d); var k = ['output', 'text', 'answer', 'message']; for (var i = 0; i < k.length; i++) if (typeof d[k[i]] === 'string') return d[k[i]]; return JSON.stringify(d) }
  function show() { document.getElementById('welcome').hidden = true; list.hidden = false; form.hidden = false; input.focus() }
  cfg.initial.forEach(function (m) { add('bot', m) })
  if (cfg.welcome) { list.hidden = true; form.hidden = true; document.getElementById('welcome').hidden = false; document.getElementById('start').onclick = show }
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit() } })
  form.addEventListener('submit', function (e) {
    e.preventDefault()
    var t = input.value.trim()
    if (!t || send.disabled) return
    add('user', t); input.value = ''; send.disabled = true
    var wait = document.createElement('div'); wait.className = 'typing'; wait.textContent = '…'; list.appendChild(wait)
    fetch(location.pathname, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'sendMessage', sessionId: sid, chatInput: t }) })
      .then(function (r) { return r.json().catch(function () { return {} }).then(function (d) { add(r.ok && r.status !== 202 ? 'bot' : 'error', r.ok && r.status !== 202 ? reply(d) : (d && d.message) || 'Something went wrong') }) })
      .catch(function () { add('error', 'Could not reach the chat') })
      .finally(function () { wait.remove(); send.disabled = false; input.focus() })
  })
})()
</script></body></html>`
}

const PAGE_CSP = (nonce: string) => `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src https: data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`

export async function handleChatPath(request: NextRequest, segments: string[]): Promise<NextResponse> {
  const [workflowId = '', nodeId = '', ...rest] = segments
  const found = rest.length ? null : await findChatTarget(workflowId, nodeId)
  if (!found) return json({ code: 404, message: 'This chat is not available.', hint: 'Activate the workflow and turn on "Make Chat Publicly Available" on its Chat Trigger.' }, 404)
  const node = found.node
  const cors = corsHeaders(node, request.headers.get('origin'))
  const method = request.method.toUpperCase()

  if (method === 'GET' || method === 'HEAD') {
    if (node.config?.mode === 'webhook') return json({ message: 'This chat is embedded: POST { action, sessionId, chatInput } to this address.' }, 404, cors)
    const nonce = randomBytes(16).toString('base64')
    return new NextResponse(method === 'HEAD' ? null : renderChatPage(node, nonce), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PAGE_CSP(nonce), 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' },
    })
  }
  if (method !== 'POST') return json({ message: 'Use GET for the page or POST to send a message' }, 405, cors)

  const raw = await readCappedBody(request)
  if (raw === null) return json({ message: `The body is over ${MAX_BODY_BYTES / 1024} KB` }, 413, cors)
  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw || '{}')
    body = isPlainObject(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return json({ message: 'Send JSON: { action, sessionId, chatInput }' }, 400, cors)
  }
  const action = String(body.action ?? 'sendMessage')
  // No chat history is kept here; memory belongs to the agent's own memory option.
  if (action === 'loadPreviousSession') return json({ data: [] }, 200, cors)
  if (action !== 'sendMessage') return json({ message: `Unknown action "${action}"` }, 400, cors)
  const chatInput = body.chatInput
  if (typeof chatInput !== 'string' || !chatInput.trim()) return json({ message: 'chatInput is required' }, 400, cors)
  if (chatInput.length > MAX_INPUT) return json({ message: `chatInput is over ${MAX_INPUT} characters` }, 413, cors)
  const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim().slice(0, 200) : randomBytes(12).toString('hex')

  try {
    const r = await startRun({ workflowId: found.workflowId, subject: { type: 'none' }, source: 'webhook', startNodeId: node.id, triggerData: { sessionId, action: 'sendMessage', chatInput } })
    if ('skipped' in r) return json({ message: `The workflow could not start (${r.skipped})` }, r.skipped === 'not_active' || r.skipped === 'not_found' ? 404 : 409, cors)
    const { answer, settled } = await waitForAnswer(r.run.id)
    if (opts(node).responseMode === 'responseNode') {
      if (answer?.respond) return json(answer.respond.body ?? {}, answer.respond.status, { ...cors, ...answer.respond.headers })
      if (!settled) return json({ message: 'The workflow is still working on it', runId: r.run.id }, 202, cors)
      return json({ message: answer?.status === 'failed' ? 'Error in workflow' : 'No Respond to Webhook node ran' }, 500, cors)
    }
    if (!settled) return json({ message: 'The workflow is still working on it', runId: r.run.id }, 202, cors)
    if (answer?.status === 'failed') return json({ message: 'Error in workflow' }, 500, cors)
    return json(chatAnswer(answer?.result ?? []), 200, cors)
  } catch (e) {
    if (e instanceof WorkflowError) return json({ message: e.message }, e.status, cors)
    console.error('[workflow] chat call failed:', (e as Error)?.message)
    return json({ message: 'Could not start the workflow' }, 500, cors)
  }
}

export function chatPreflight(request: NextRequest): NextResponse {
  return new NextResponse(null, { status: 204, headers: { 'access-control-allow-origin': request.headers.get('origin') ?? '*', 'access-control-allow-methods': 'GET,POST', 'access-control-allow-headers': request.headers.get('access-control-request-headers') ?? 'content-type' } })
}
