// The pages that follow a submitted form, n8n style. A Wait on form submitted, or a Form page, parks its run on a token; the
// page at $execution.resumeFormUrl (<root>/form-waiting/<token>) is that node's form, from the version the run is on. A
// submission resumes the run through the event inbox; the browser then follows the run to the next page that waits, or to
// what a Form Ending shows. The token in the path is the credential, and it works once.

import { NextResponse } from 'next/server'
import { outreachPool } from '../../db'
import { load } from '../engine/state'
import type { WorkflowGraph, WorkflowNode } from '../types'
import { resumeByToken, resumeFormUrl, TOKEN_PATTERN } from '../webhooks'
import { page, readSubmission, renderForm, safeHtml, thanks } from './form-trigger'

const FOLLOW_MS = 25_000
const STEP_MS = 300

/** A node that shows a form while its run waits on it. */
const isFormPage = (n: WorkflowNode | undefined): n is WorkflowNode =>
  !!n && ((n.type === 'core.wait' && n.config?.resume === 'form') || (n.type === 'core.form' && (n.config?.operation ?? 'page') === 'page'))

interface RunAt {
  status: string
  nodeId: string | null
  token: string | null
  graph: WorkflowGraph | null
  node: WorkflowNode | undefined
}

async function runAt(where: { runId: string } | { token: string }): Promise<RunAt | null> {
  const r =
    'token' in where
      ? await outreachPool().query(
          `SELECT id, status, workflow_id, version_id, current_node_id, wait->'match'->>'token' AS token FROM workflow_runs
            WHERE status = 'waiting' AND wait->>'event' = 'webhook' AND wait->'match'->>'token' = $1 LIMIT 1`,
          [where.token]
        )
      : await outreachPool().query(`SELECT id, status, workflow_id, version_id, current_node_id, wait->'match'->>'token' AS token FROM workflow_runs WHERE id = $1`, [where.runId])
  const row = r.rows?.[0]
  if (!row) return null
  const l = await load({ workflow_id: row.workflow_id, version_id: row.version_id })
  return { status: row.status, nodeId: row.current_node_id ?? null, token: row.token ?? null, graph: l?.graph ?? null, node: row.current_node_id ? l?.nodes.get(row.current_node_id) : undefined }
}

const gone = () => page('Form not available', '<h1>This form is not available</h1><p class="d">It has already been sent, or the workflow stopped waiting for it.</p>', '', 410)

/** What a Form Ending reached by the run shows; null when none ran. */
async function ending(runId: string, graph: WorkflowGraph): Promise<NextResponse | null> {
  const ends = graph.nodes.filter(n => n.type === 'core.form' && n.config?.operation === 'completion').map(n => n.id)
  if (!ends.length) return null
  const r = await outreachPool().query(`SELECT data->'nodeState' AS states FROM workflow_run_data WHERE run_id = $1 AND key = '__state'`, [runId])
  const states = (r.rows?.[0]?.states ?? {}) as Record<string, Record<string, string> | undefined>
  const end = ends.map(id => states[id]).find(Boolean)
  if (!end) return null
  if (end.respondWith === 'redirect') return /^https?:\/\//i.test(end.redirectUrl ?? '') ? NextResponse.redirect(end.redirectUrl, 303) : null
  if (end.respondWith === 'showText') return page(end.pageTitle || 'Form', safeHtml(end.text ?? ''))
  const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
  return page(end.pageTitle || end.title || 'Form', `<h1>${esc(end.title || 'Form submitted')}</h1>${end.message ? `<p class="d">${esc(end.message)}</p>` : ''}`)
}

/** After a submission: the next page the run waits on, else its ending, else the node's thank-you page. */
export async function nextScreen(runId: string, from: WorkflowNode, usedToken?: string): Promise<NextResponse> {
  const until = Date.now() + FOLLOW_MS
  while (Date.now() < until) {
    const at = await runAt({ runId })
    if (!at) break
    // Until the inbox delivers the submission the run still waits on the page just sent (its used token).
    if (at.status === 'waiting' && at.token === usedToken) {
      await new Promise(res => setTimeout(res, STEP_MS))
      continue
    }
    if (at.status === 'waiting' && at.token && isFormPage(at.node)) return NextResponse.redirect(resumeFormUrl(at.token), 303)
    if (at.status === 'completed' || at.status === 'failed' || at.status === 'cancelled') {
      const end = at.graph ? await ending(runId, at.graph) : null
      if (end) return end
      if (at.status === 'failed') return page('Problem', '<h1>There was a problem with your submission</h1>', '', 500)
      return thanks(from)
    }
    // Waiting on something else (a timer, a reply): the person is done here.
    if (at.status === 'waiting' && at.nodeId && at.nodeId !== from.id) return thanks(from)
    await new Promise(res => setTimeout(res, STEP_MS))
  }
  return thanks(from)
}

export async function handleWaitingForm(req: Request, token: string): Promise<NextResponse> {
  if (!TOKEN_PATTERN.test(token)) return gone()
  const at = await runAt({ token })
  if (!at || !isFormPage(at.node)) return gone()
  const node = at.node
  if (req.method === 'GET') return renderForm(node)
  const sub = await readSubmission(node, req)
  if ('error' in sub) return renderForm(node, sub.error)
  const body = { ...sub.json, submittedAt: new Date().toISOString(), ...(Object.keys(sub.binary).length ? { __binary: sub.binary } : {}) }
  const r = await resumeByToken(token, body, {})
  if (!r.found) return gone()
  // A Wait shows its own thank-you; a Form page leads on through the form.
  return node.type === 'core.form' ? nextScreen(r.runId, node, token) : thanks(node)
}
