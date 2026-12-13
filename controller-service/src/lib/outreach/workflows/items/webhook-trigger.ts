// The n8n Webhook trigger (core.webhook): finds the active items workflow that listens on a path and method, checks the
// caller against the node's authentication (a connection, so no secret is typed in the editor) and builds the item n8n
// hands on: { headers, params, query, body, webhookUrl, executionMode }.

import { timingSafeEqual } from 'node:crypto'
import { jwtVerify } from 'jose'
import { outreachPool } from '../../db'
import { loadConnection } from '../connections'
import { resolveSecrets } from '../secrets'
import type { WorkflowGraph, WorkflowNode } from '../types'
import { isPlainObject } from '../webhooks'

export const WEBHOOK_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const

export const cleanPath = (p: unknown): string => String(p ?? '').trim().replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/')

export interface WebhookTarget {
  workflowId: string
  versionId: string
  graph: WorkflowGraph
  node: WorkflowNode
  /** Values of `:name` segments in the node's path. */
  params: Record<string, string>
}

/** Matches "orders/:id" against "orders/42"; exact paths win over ones with parameters. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const a = cleanPath(pattern).split('/')
  const b = cleanPath(path).split('/')
  if (a.length !== b.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':') && a[i].length > 1) params[a[i].slice(1)] = decodeURIComponent(b[i])
    else if (a[i] !== b[i]) return null
  }
  return params
}

const methodOf = (n: WorkflowNode) => String(n.config?.httpMethod ?? 'GET').toUpperCase()

/** Webhook nodes of a graph that answer this method and path, exact paths first. */
export function webhookNodesFor(graph: WorkflowGraph, method: string, path: string): { node: WorkflowNode; params: Record<string, string> }[] {
  const out: { node: WorkflowNode; params: Record<string, string>; exact: boolean }[] = []
  for (const n of graph.nodes) {
    if (n.type !== 'core.webhook' || n.disabled) continue
    if (methodOf(n) !== method && !(method === 'HEAD' && methodOf(n) === 'GET')) continue
    // A node with no path answers on its id, as n8n's does on its webhook id.
    const params = matchPath(cleanPath(n.config?.path) || n.id, path)
    if (params) out.push({ node: n, params, exact: !Object.keys(params).length })
  }
  return out.sort((x, y) => Number(y.exact) - Number(x.exact))
}

/** The active workflow (published version) whose Webhook node answers `method path`. */
export async function findWebhookTarget(method: string, path: string): Promise<WebhookTarget | null> {
  const r = await outreachPool().query(
    `SELECT w.id, w.current_version_id, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
      WHERE w.status = 'active' AND w.scope = 'outreach' AND v.graph->>'engine' = 'items'
        AND jsonb_path_exists(v.graph, '$.nodes[*] ? (@.type == "core.webhook")')
      ORDER BY w.created_at`
  )
  let best: (WebhookTarget & { exact: boolean }) | null = null
  for (const row of r.rows ?? []) {
    const graph = row.graph as WorkflowGraph
    const hit = webhookNodesFor(graph, method, path)[0]
    if (!hit) continue
    const exact = !Object.keys(hit.params).length
    if (!best || (exact && !best.exact)) best = { workflowId: row.id, versionId: row.current_version_id, graph, node: hit.node, params: hit.params, exact }
    if (best.exact) break
  }
  if (!best) return null
  const { exact: _exact, ...target } = best
  return target
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export type AuthResult = { ok: true } | { ok: false; status: number; message: string; challenge?: string }

/** The caller against the node's authentication: Basic (basic connection), Header (header connection), JWT (bearer connection = the HS256 secret). */
export async function checkWebhookAuth(node: WorkflowNode, headers: Headers): Promise<AuthResult> {
  const mode = String(node.config?.authentication ?? 'none')
  if (mode === 'none') return { ok: true }
  const connId = typeof node.config?.connectionId === 'string' ? node.config.connectionId : ''
  const conn = connId ? await loadConnection(connId) : null
  if (!conn) return { ok: false, status: 500, message: 'The webhook has no credentials set up' }
  const values = resolveSecrets(conn.secretNames)
  const [a, b] = conn.secretNames.map(n => values[n] ?? '')
  if (mode === 'basicAuth') {
    const challenge = 'Basic realm="Webhook"'
    if (conn.kind !== 'basic' || !a || !b) return { ok: false, status: 500, message: 'The webhook credentials are not a Basic Auth connection' }
    const h = headers.get('authorization') ?? ''
    if (!h.toLowerCase().startsWith('basic ')) return { ok: false, status: 401, message: 'Authorization is required', challenge }
    const given = Buffer.from(h.slice(6).trim(), 'base64').toString('utf8')
    return same(given, `${a}:${b}`) ? { ok: true } : { ok: false, status: 403, message: 'Authorization data is wrong', challenge }
  }
  if (mode === 'headerAuth') {
    if (conn.kind !== 'header' || !a) return { ok: false, status: 500, message: 'The webhook credentials are not a Header Auth connection' }
    const name = (conn.settings.headerName || 'X-API-Key').toLowerCase()
    const given = headers.get(name)
    if (!given) return { ok: false, status: 401, message: 'Authorization data is missing' }
    return same(given, a) ? { ok: true } : { ok: false, status: 403, message: 'Authorization data is wrong' }
  }
  if (mode === 'jwtAuth') {
    if (conn.kind !== 'bearer' || !a) return { ok: false, status: 500, message: 'The webhook credentials are not a JWT (bearer) connection' }
    const h = headers.get('authorization') ?? ''
    const token = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : ''
    if (!token) return { ok: false, status: 401, message: 'No token provided' }
    try {
      await jwtVerify(token, new TextEncoder().encode(a))
      return { ok: true }
    } catch {
      return { ok: false, status: 403, message: 'The token is not valid' }
    }
  }
  return { ok: false, status: 500, message: `Unknown authentication "${mode}"` }
}

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegrambot|discordbot|slackbot|linkedinbot|embedly|preview/i

/** Option checks n8n makes before running: IP allow list and bots. */
export function refuseCaller(node: WorkflowNode, headers: Headers): { status: number; message: string } | null {
  const o = (isPlainObject(node.config?.options) ? node.config.options : {}) as Record<string, unknown>
  if (o.ignoreBots === true && BOT.test(headers.get('user-agent') ?? '')) return { status: 403, message: 'Bots are ignored' }
  const list = String(o.ipWhitelist ?? '').split(',').map(s => s.trim()).filter(Boolean)
  if (list.length) {
    const ip = (headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || headers.get('x-real-ip') || ''
    if (!list.includes(ip)) return { status: 403, message: 'IP is not whitelisted to access the webhook!' }
  }
  return null
}

/** The body as n8n gives it: JSON, a form as an object, else text (rawBody keeps the text as received). */
export function parseBody(raw: string, contentType: string, rawBody: boolean): unknown {
  if (!raw) return {}
  if (rawBody) return raw
  const ct = contentType.toLowerCase()
  if (ct.includes('application/json') || ct.includes('+json')) {
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  }
  if (ct.includes('application/x-www-form-urlencoded')) {
    const out: Record<string, string | string[]> = {}
    for (const [k, v] of new URLSearchParams(raw)) {
      const prev = out[k]
      out[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v]
    }
    return out
  }
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

const HIDDEN_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization', 'x-workflow-token'])
// Added on our side (the middleware's response headers, Next internals, tenant routing), not sent by the caller.
const OWN_HEADERS = new Set(['x-frame-options', 'x-xss-protection', 'referrer-policy', 'permissions-policy', 'strict-transport-security', 'accept-ch', 'x-content-type-options', 'content-security-policy'])
const OWN_PREFIXES = ['x-middleware-', 'x-invoke-', 'x-next-', 'next-', 'x-tenant', 'x-jeffi-', 'x-matched-path']

/** Every header the caller sent, as n8n passes them, with credentials masked so they never reach run data. */
export function requestHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  headers.forEach((v, k) => {
    if (OWN_HEADERS.has(k) || OWN_PREFIXES.some(p => k.startsWith(p))) return
    out[k] = HIDDEN_HEADERS.has(k) ? '[hidden]' : v.slice(0, 2000)
  })
  return out
}

export function webhookItem(o: { headers: Headers; query: URLSearchParams; params: Record<string, string>; body: unknown; webhookUrl: string; test: boolean }): Record<string, unknown> {
  const query: Record<string, string | string[]> = {}
  for (const [k, v] of o.query) {
    const prev = query[k]
    query[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v]
  }
  return { headers: requestHeaders(o.headers), params: o.params, query, body: o.body, webhookUrl: o.webhookUrl, executionMode: o.test ? 'test' : 'production' }
}

/** CORS headers for the node's allowed origins ('*' by default, as n8n). */
export function corsHeaders(node: WorkflowNode, origin: string | null): Record<string, string> {
  const o = (isPlainObject(node.config?.options) ? node.config.options : {}) as Record<string, unknown>
  const allowed = String(o.allowedOrigins ?? '*').split(',').map(s => s.trim()).filter(Boolean)
  if (!origin) return {}
  if (allowed.includes('*')) return { 'access-control-allow-origin': '*' }
  return allowed.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}
}

/** What a finished run answers in "When Last Node Finishes" mode. */
export function lastNodeAnswer(node: WorkflowNode, items: Record<string, unknown>[]): { body: unknown; empty: boolean } {
  const mode = String(node.config?.responseData ?? 'firstEntryJson')
  const o = (isPlainObject(node.config?.options) ? node.config.options : {}) as Record<string, unknown>
  if (mode === 'noData' || o.noResponseBody === true) return { body: null, empty: true }
  if (mode === 'allEntries') return { body: items, empty: false }
  const first = items[0] ?? {}
  const prop = typeof o.responsePropertyName === 'string' && o.responsePropertyName.trim() ? o.responsePropertyName.trim() : ''
  return { body: prop && prop in first ? first[prop] : first, empty: false }
}

/** The draft that listens for a test call on this method and path ("Listen for test event" in the editor). */
export async function findListeningDraft(method: string, path: string): Promise<{ workflowId: string; node: WorkflowNode; params: Record<string, string> } | null> {
  const r = await outreachPool().query(
    `SELECT id, draft_graph FROM workflows
      WHERE scope = 'outreach' AND archived_at IS NULL AND test_listen_until > now() AND draft_graph->>'engine' = 'items'
      ORDER BY test_listen_until DESC`
  )
  for (const row of r.rows ?? []) {
    const hit = webhookNodesFor(row.draft_graph as WorkflowGraph, method, path)[0]
    if (hit) return { workflowId: row.id, ...hit }
  }
  return null
}
