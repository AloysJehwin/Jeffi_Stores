import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { outreachPool } from '../db'
import { resolveSecrets, SECRET_NAME } from './secrets'
import type { WorkflowGraph } from './types'

// Helpers for the workflow webhooks: the trigger URL (api/webhooks/outreach-workflows/[id]), its test URL, and the resume
// URL of a wait.webhook node. Nothing here holds a secret: the HMAC key is a platform secret read by name (secrets.ts), the
// resume token is random and lives in the parked run's wait.

export const MAX_BODY_BYTES = 256 * 1024
export const TEST_LISTEN_MS = 2 * 60_000
/** `when finished` waits this long for the run to end or reach webhook.respond, then answers 202. */
export const RESPOND_WAIT_MS = 25_000
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,64}$/

const rootUrl = () => `https://${process.env.PLATFORM_ROOT_DOMAIN || 'jeffistores.in'}/api/webhooks/outreach-workflows`
export const triggerUrl = (workflowId: string): string => `${rootUrl()}/${workflowId}`
export const testUrl = (workflowId: string): string => `${rootUrl()}/${workflowId}/test`
export const resumeUrl = (token: string): string => `${rootUrl()}/resume/${token}`
/** The form page of a Wait on form submitted ($execution.resumeFormUrl). */
export const resumeFormUrl = (token: string): string => `${rootUrl()}/form-waiting/${token}`
/** n8n-style Webhook node addresses: production, and the test one the editor listens on. */
export const webhookPathUrl = (path: string, test = false): string => `${rootUrl()}/${test ? 'w-test' : 'w'}/${path.replace(/^\/+/, '')}`
/** n8n-style Form Trigger pages. */
export const formPageUrl = (path: string, test = false): string => `${rootUrl()}/${test ? 'form-test' : 'form'}/${path.replace(/^\/+/, '')}`
/** n8n-style Chat Trigger: <base><workflowId>/<nodeId>. */
export const chatPageUrl = (path: string): string => `${rootUrl()}/chat/${path.replace(/^\/+/, '')}`

/** 32 random bytes, url-safe. */
export const newResumeToken = (): string => randomBytes(32).toString('base64url')

export const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export const bodyHash = (raw: string): string => createHash('sha256').update(raw).digest('hex')

/** The request body as text, or null when it is over `max` bytes (the declared length is checked first, then the stream). */
export async function readCappedBody(request: Request, max = MAX_BODY_BYTES): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) return null
  const reader = request.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** HMAC-SHA256 of the raw body under the named platform secret, hex, with an optional `sha256=` prefix on the header; constant-time compare. */
export function verifySignature(secretName: string, header: string | null, raw: string): boolean {
  if (!SECRET_NAME.test(secretName) || !header) return false
  const key = resolveSecrets([secretName])[secretName]
  if (!key) return false
  const given = header.trim().replace(/^sha256=/i, '').toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(given)) return false
  const want = createHmac('sha256', key).update(raw).digest()
  return timingSafeEqual(want, Buffer.from(given, 'hex'))
}

/** A value at a dotted path of the body ('customer.phone'). */
export function readPath(body: unknown, path: string): unknown {
  let cur: unknown = body
  for (const key of path.split('.').filter(Boolean)) {
    if (!isPlainObject(cur) && !Array.isArray(cur)) return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

// What a caller's headers add to a resume or a sample: no credentials, no signature.
const KEPT_HEADERS = ['content-type', 'user-agent', 'x-request-id', 'x-event', 'x-event-type', 'x-delivery-id', 'x-forwarded-for']
export function pickHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of KEPT_HEADERS) {
    const v = headers.get(k)
    if (v) out[k] = v.slice(0, 300)
  }
  return out
}

/** Headers a webhook.respond node may not set. */
const FORBIDDEN_RESPONSE_HEADERS = new Set(['set-cookie', 'content-length', 'transfer-encoding', 'connection', 'host', 'content-encoding'])
export function safeResponseHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isPlainObject(raw)) return out
  for (const [k, v] of Object.entries(raw).slice(0, 20)) {
    const name = k.trim().toLowerCase()
    const value = typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : null
    if (!/^[a-z0-9-]{1,64}$/.test(name) || FORBIDDEN_RESPONSE_HEADERS.has(name) || value === null || value.length > 1000 || /[\r\n\0]/.test(value)) continue
    out[name] = value
  }
  return out
}

// ---- idempotency ----

export interface IdempotentRun {
  id: string
  bodyHash: string | null
}

/** The run an Idempotency-Key already started on this workflow (source_ref idem:<key>). */
export async function findIdempotentRun(workflowId: string, key: string): Promise<IdempotentRun | null> {
  const r = await outreachPool().query(`SELECT id, context->'trigger'->'data'->>'_bodyHash' AS body_hash FROM workflow_runs WHERE workflow_id = $1 AND source_ref = $2`, [workflowId, `idem:${key}`])
  const row = r.rows?.[0]
  return row ? { id: row.id, bodyHash: row.body_hash ?? null } : null
}

// ---- the test URL ----

/** The draft's graph and whether a test call is being listened for. Drafts count: a test call needs no publish. */
export interface TestSample {
  body: unknown
  headers: Record<string, string>
  at: string
  /** The trigger node that caught it (items workflows). */
  nodeId?: string
  /** The last call each trigger node caught, so a Form sample never feeds a Webhook. */
  byNode?: Record<string, { body: unknown; headers: Record<string, string>; at: string }>
}

export async function getListenState(workflowId: string): Promise<{ graph: WorkflowGraph; listening: boolean; until: string | null; sample: TestSample | null } | null> {
  const r = await outreachPool().query(`SELECT draft_graph, test_listen_until, test_sample FROM workflows WHERE id = $1 AND scope = 'outreach' AND archived_at IS NULL`, [workflowId])
  const row = r.rows?.[0]
  if (!row) return null
  const until = row.test_listen_until ? new Date(row.test_listen_until) : null
  return { graph: row.draft_graph ?? { nodes: [], edges: [] }, listening: !!until && until.getTime() > Date.now(), until: until ? until.toISOString() : null, sample: row.test_sample ?? null }
}

/** Opens (or with `false` closes) the 2-minute window in which a POST to the test URL is captured. */
export async function setListening(workflowId: string, on: boolean, now = new Date()): Promise<string | null> {
  const until = on ? new Date(now.getTime() + TEST_LISTEN_MS) : null
  const r = await outreachPool().query(`UPDATE workflows SET test_listen_until = $2 WHERE id = $1 AND scope = 'outreach' AND archived_at IS NULL RETURNING id`, [workflowId, until])
  return r.rows?.[0] ? (until ? until.toISOString() : null) : null
}

/** Keeps the call as the trigger's sample and closes the window (one call is captured per click). False when nobody was listening. */
export async function captureSample(workflowId: string, sample: { body: unknown; headers: Record<string, string>; nodeId?: string }, now = new Date()): Promise<boolean> {
  const { nodeId, ...call } = sample
  const kept = { ...call, at: now.toISOString() }
  const r = await outreachPool().query(
    `UPDATE workflows SET test_sample = CASE WHEN $4::text IS NULL THEN $2::jsonb
       ELSE $2::jsonb || jsonb_build_object('nodeId', $4::text, 'byNode', COALESCE(test_sample->'byNode', '{}'::jsonb) || jsonb_build_object($4::text, $2::jsonb)) END,
       test_listen_until = NULL
     WHERE id = $1 AND scope = 'outreach' AND archived_at IS NULL AND test_listen_until > $3 RETURNING id`,
    [workflowId, JSON.stringify(kept), now, nodeId ?? null]
  )
  return !!r.rows?.[0]
}

// ---- the resume URL ----

/** The waiting run a wait.webhook token belongs to; null once it resumed, timed out or never existed. */
export async function findRunByResumeToken(token: string): Promise<{ id: string; subjectType: string; subjectId: string | null } | null> {
  if (!TOKEN_PATTERN.test(token)) return null
  const r = await outreachPool().query(`SELECT id, subject_type, subject_id FROM workflow_runs WHERE status = 'waiting' AND wait->>'event' = 'webhook' AND wait->'match'->>'token' = $1 LIMIT 1`, [token])
  const row = r.rows?.[0]
  return row ? { id: row.id, subjectType: row.subject_type, subjectId: row.subject_id ?? null } : null
}

/** Delivers a call to the resume URL through the inbox. `resumed` false means the run was busy: the inbox retries it. */
export async function resumeByToken(token: string, body: unknown, headers: Record<string, string>): Promise<{ found: false } | { found: true; runId: string; resumed: boolean }> {
  const run = await findRunByResumeToken(token)
  if (!run) return { found: false }
  const { emitWorkflowEvent } = await import('./engine/events')
  const r = await emitWorkflowEvent({ kind: 'webhook', subjectType: run.subjectType as 'contact', subjectId: run.subjectId, data: { token, body, headers }, dedupeKey: `resume:${token}` })
  return { found: true, runId: run.id, resumed: r.resumed > 0 }
}

// ---- answering the caller ----

export interface RunAnswer {
  status: string
  outcome: string | null
  respond: { status: number; headers: Record<string, string>; body: unknown } | null
  /** Items runs: the last node's items (first 50), set when the run completes. */
  result?: Record<string, unknown>[]
}

/** The run's state, and the answer of a webhook.respond node that has run (its output is on the run's context). */
export async function readRunAnswer(runId: string): Promise<RunAnswer | null> {
  const r = await outreachPool().query(
    `SELECT r.status, r.outcome, r.context->'nodes' AS nodes, r.context->'result' AS result, v.graph FROM workflow_runs r JOIN workflow_versions v ON v.id = r.version_id WHERE r.id = $1`,
    [runId]
  )
  const row = r.rows?.[0]
  if (!row) return null
  const graph: WorkflowGraph = row.graph ?? { nodes: [], edges: [] }
  const nodes = (row.nodes ?? {}) as Record<string, unknown>
  let respond: RunAnswer['respond'] = null
  for (const n of graph.nodes) {
    const out = n.type === 'webhook.respond' || n.type === 'core.respondToWebhook' ? nodes[n.id] : null
    if (isPlainObject(out) && out.responded === true) {
      respond = { status: Number(out.status) || 200, headers: safeResponseHeaders(out.headers), body: out.body ?? null }
      break
    }
  }
  const items = isPlainObject(row.result) && Array.isArray(row.result.items) ? (row.result.items as Record<string, unknown>[]) : undefined
  return { status: row.status, outcome: row.outcome ?? null, respond, ...(items ? { result: items } : {}) }
}

const sleep = (ms: number) => new Promise(res => setTimeout(res, ms))

/** Polls until the run ends or a webhook.respond ran, for at most `waitMs`; the last answer otherwise. */
export async function waitForAnswer(runId: string, waitMs = RESPOND_WAIT_MS, stepMs = 500): Promise<{ answer: RunAnswer | null; settled: boolean }> {
  const t0 = Date.now()
  let answer: RunAnswer | null = null
  for (;;) {
    answer = await readRunAnswer(runId)
    if (!answer) return { answer, settled: false }
    if (answer.respond || ['completed', 'failed', 'cancelled'].includes(answer.status)) return { answer, settled: true }
    if (Date.now() - t0 + stepMs > waitMs) return { answer, settled: false }
    await sleep(stepMs)
  }
}
