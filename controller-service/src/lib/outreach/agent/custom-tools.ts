import { outreachPool } from '../db'
import { applyAuth, ConnectionError, loadConnection, resolveUrl, scrubSecrets, type Connection } from '../workflows/connections'
import { buildHeaders, HttpRefused, httpTokenFetch, send, stripSecretTokens, vetUrl } from '../workflows/nodes/http'
import { redactString } from '../workflows/redact'
import type { OutreachCall, OutreachContact } from '../types'
import type { CustomToolSpec } from './types'

// The tools a workflow's canvas builds for a call's agent (tool.http, tool.workflow, tool.event). The model sees short text, never raw
// responses; the connection's credentials stay on this side.

const TEXT_CAP = 600
const DEFAULT_TIMEOUT_S = { http: 5, workflow: 10, event: 5, google: 8, node: 20 } as const
const POLL_MS = 400
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export interface CustomToolResult {
  ok: boolean
  /** What the model hears. */
  text?: string
  error?: string
}

export interface CustomToolInput {
  spec: CustomToolSpec
  args: unknown
  timeoutS?: number
  contact: Pick<OutreachContact, 'id'>
  call: Pick<OutreachCall, 'id'> & { workflow_run_id?: string | null }
}

const clip = (v: unknown): string => {
  const s = typeof v === 'string' ? v : JSON.stringify(v) ?? ''
  return s.length > TEXT_CAP ? `${s.slice(0, TEXT_CAP)}…` : s
}

/** Only the parameters the tool declares, as the strings the schema asks for. */
function declaredArgs(spec: CustomToolSpec, raw: unknown): Record<string, string> {
  const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const props = Object.keys(((spec.inputSchema as { properties?: Record<string, unknown> }).properties ?? {}) as Record<string, unknown>)
  const out: Record<string, string> = {}
  for (const k of props) if (given[k] !== undefined && given[k] !== null) out[k] = String(given[k]).slice(0, 500)
  return out
}

async function runHttp(i: CustomToolInput, timeoutS: number): Promise<CustomToolResult> {
  const c = i.spec.config
  const method = String(c.method ?? 'GET').toUpperCase()
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { ok: false, error: 'bad_method' }
  const args = declaredArgs(i.spec, i.args)
  let secrets: string[] = []
  try {
    let rawUrl = stripSecretTokens(String(c.url ?? ''))
    let conn: Connection | null = null
    const connectionId = typeof c.connectionId === 'string' ? c.connectionId.trim() : ''
    if (connectionId) {
      conn = await loadConnection(connectionId)
      if (!conn) return { ok: false, error: 'connection_missing' }
      rawUrl = resolveUrl(conn, rawUrl)
    }
    const target = await vetUrl(rawUrl)
    const built = await buildHeaders(c.headers)
    let headers = built.headers
    secrets = built.secrets
    let body: string | null = null
    if (method === 'GET' || method === 'DELETE') for (const [k, v] of Object.entries(args)) target.url.searchParams.set(k, v)
    else {
      let base: Record<string, unknown> = {}
      const text = stripSecretTokens(String(c.body ?? '')).trim()
      if (text) {
        try {
          const parsed = JSON.parse(text)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) base = parsed
          else return { ok: false, error: 'bad_body' }
        } catch {
          return { ok: false, error: 'bad_body' }
        }
      }
      body = JSON.stringify({ ...base, ...args })
    }
    if (conn) {
      const auth = await applyAuth(conn, { url: target.url, method, body }, httpTokenFetch)
      headers = { ...headers, ...auth.headers }
      for (const [k, v] of auth.query) target.url.searchParams.set(k, v)
      secrets = [...secrets, ...auth.secrets]
    }
    const res = await send(target, method, body, headers, AbortSignal.timeout(timeoutS * 1000))
    if (res.truncated) return { ok: false, error: 'response_too_large' }
    let parsed: unknown = res.body
    try {
      parsed = res.body ? JSON.parse(res.body) : ''
    } catch {
      /* plain text */
    }
    const text = redactString(clip(scrubSecrets(parsed, secrets)), { secrets, maskPhones: true })
    return res.status >= 200 && res.status < 300 ? { ok: true, text: text || 'Done.' } : { ok: false, error: `http_${res.status}`, text }
  } catch (e) {
    const refused = e instanceof HttpRefused || e instanceof ConnectionError
    const timedOut = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError'
    return { ok: false, error: redactString(timedOut ? 'timeout' : refused ? (e as HttpRefused).code : 'failed', { secrets }) }
  }
}

async function runWorkflow(i: CustomToolInput, timeoutS: number): Promise<CustomToolResult> {
  const workflowId = String(i.spec.config.workflowId ?? '')
  const parentId = i.call.workflow_run_id
  if (!workflowId || !parentId) return { ok: false, error: 'not_available' }
  const pool = outreachPool()
  const parent = (await pool.query(`SELECT workflow_id, source, is_dry, context->'trigger'->'data'->'_depth' AS depth FROM workflow_runs WHERE id = $1`, [parentId])).rows[0] as { workflow_id: string; source: string; is_dry: boolean | null; depth: unknown } | undefined
  if (!parent) return { ok: false, error: 'not_available' }
  if (parent.workflow_id === workflowId) return { ok: false, error: 'same_workflow' }
  const depth = Number(parent.depth ?? 0) || 0
  if (depth >= 3) return { ok: false, error: 'too_deep' }
  const [{ childContract, buildInputs }, { startRun }] = await Promise.all([
    import('../workflows/nodes/callable').then(m => ({ childContract: m.childContract, buildInputs: m.buildInputs })),
    import('../workflows/runs'),
  ])
  const contract = await childContract(workflowId)
  if (!contract) return { ok: false, error: 'not_callable' }
  const raw = i.args && typeof i.args === 'object' && !Array.isArray(i.args) ? (i.args as Record<string, unknown>) : {}
  const built = buildInputs(contract.inputs, raw)
  if ('error' in built) return { ok: false, error: built.error.slice(0, 200) }
  // A test call runs the workflow as a test; a live call runs it live.
  const started = await startRun({
    workflowId,
    subject: { type: 'contact', id: i.contact.id },
    source: parent.source === 'test' ? 'test' : 'manual',
    sourceRef: `calltool:${i.call.id}:${i.spec.nodeId}:${Date.now()}`,
    parentRunId: parentId,
    triggerData: { ...built.data, parentRunId: parentId, _depth: depth + 1 },
    dry: !!parent.is_dry,
    advance: false,
  })
  if ('skipped' in started) return { ok: false, error: started.skipped }
  const runId = started.run.id
  const { advanceRun } = await import('../workflows/engine')
  const deadline = Date.now() + timeoutS * 1000
  let box: ReturnType<typeof setTimeout> | undefined
  await Promise.race([advanceRun(runId).catch(() => null), new Promise(r => (box = setTimeout(r, timeoutS * 1000)))])
  clearTimeout(box)
  for (;;) {
    const row = (await pool.query(`SELECT status, outcome, error, context->'result' AS result FROM workflow_runs WHERE id = $1`, [runId])).rows[0] as { status: string; outcome?: string | null; error?: string | null; result?: unknown } | undefined
    if (row && (row.status === 'completed' || row.status === 'failed' || row.status === 'cancelled')) {
      if (row.status !== 'completed') return { ok: false, error: String(row.error ?? row.status).slice(0, 200) }
      const result = row.result && typeof row.result === 'object' && Object.keys(row.result as object).length ? row.result : null
      return { ok: true, text: clip(result ?? { outcome: row.outcome ?? 'done' }) }
    }
    if (Date.now() >= deadline) return { ok: true, text: 'It is still running; there is no answer yet.' }
    await sleep(POLL_MS)
  }
}

/** Raises call.event on the contact: a "When the call raises an event" node of this run picks it up while the call goes on. */
async function runEvent(i: CustomToolInput): Promise<CustomToolResult> {
  const runId = i.call.workflow_run_id
  if (!runId) return { ok: false, error: 'not_available' }
  const name = String(i.spec.config.event ?? i.spec.name)
  const { emitWorkflowEvent } = await import('../workflows/engine')
  // Not awaited: the waiting branch runs its steps in this pod while the model already has its answer.
  void emitWorkflowEvent({ kind: 'call.event', subjectType: 'contact', subjectId: i.contact.id, data: { callId: i.call.id, runId, name, nodeId: i.spec.nodeId, data: declaredArgs(i.spec, i.args) } })
  return { ok: true, text: 'Done. Carry on with the call; do not raise it again for the same thing.' }
}

/** Runs one canvas-built tool for the live call; a failure is a result the model can say something about, never a throw. */
export async function runCustomTool(i: CustomToolInput): Promise<CustomToolResult> {
  const timeoutS = i.timeoutS && i.timeoutS > 0 ? i.timeoutS : DEFAULT_TIMEOUT_S[i.spec.kind]
  try {
    if (i.spec.kind === 'event') return await runEvent(i)
    if (i.spec.kind === 'node') {
      const runId = i.call.workflow_run_id
      if (!runId) return { ok: false, error: 'no_run' }
      const { runNodeTool } = await import('../workflows/node-tool')
      const r = await runNodeTool({ runId, nodeId: String(i.spec.config.nodeId ?? i.spec.nodeId), args: i.args, timeoutS, callId: i.call.id })
      return { ok: r.ok, ...(r.text ? { text: r.text } : {}), ...(r.error ? { error: r.error } : {}) }
    }
    if (i.spec.kind === 'google') {
      const { runGoogleTool } = await import('../workflows/nodes/google-tools')
      return await runGoogleTool({ spec: i.spec, args: i.args, timeoutS, contact: i.contact, call: i.call })
    }
    return i.spec.kind === 'http' ? await runHttp(i, timeoutS) : await runWorkflow(i, timeoutS)
  } catch (e) {
    console.error(`[outreach] custom tool ${i.spec.name} failed:`, (e as Error)?.message)
    return { ok: false, error: 'failed' }
  }
}
