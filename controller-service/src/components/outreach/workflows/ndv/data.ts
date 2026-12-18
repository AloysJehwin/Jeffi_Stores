import { createContext, type MutableRefObject } from 'react'
import { FUNCTIONS } from '@controller/lib/outreach/workflows/expr/functions'
import { SCOPE_NAMES, wholeExpression } from '@controller/lib/outreach/workflows/expr'
import { resolvePath } from '@controller/lib/outreach/workflows/template'
import type { NodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { exampleRow, leadSample, workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

// Shared by the node data panel and the expression fields: the sample a run gives, the tokens a field takes, the schema rows.

/** HTML5 drag data for a field of the input tree. */
export const NDV_MIME = 'application/x-jeffi-ndv'
export const SHOW_OVER_BYTES = 1_000_000

export interface SampleStep {
  id: string
  node_id: string
  node_type: string
  status: string
  port: string | null
  attempt: number
  seq: number | null
  started_at: string
  finished_at: string | null
  error: string | null
  output: unknown
  http?: { message?: string; level?: string; data?: any }[]
}

export interface SampleRunRef {
  id: string
  status: string
  source: string
  startedAt: string
  test?: boolean
  error?: string | null
}

export interface Sample {
  run: SampleRunRef | null
  context: { trigger: { kind: string; data: Record<string, unknown> }; vars: Record<string, unknown>; nodes: Record<string, unknown>; /** The node whose exit led to the one being read. */ prev?: string | null } | null
  contact?: Record<string, unknown> | null
  steps: SampleStep[]
}

/** What a field is told about the chosen run, and where a clicked path goes. */
export interface NdvTarget {
  expression: boolean
  insert: (token: string) => void
}

export interface NdvCtx {
  scope: Record<string, unknown> | null
  /** The expression field that was focused last; a click in the input tree inserts into it. */
  target: MutableRefObject<NdvTarget | null> | null
  /** Node ids and the output keys they are known to give (run data or the manifest), for completion. */
  nodeKeys: Record<string, string[]>
}

export const NdvContext = createContext<NdvCtx>({ scope: null, target: null, nodeKeys: {} })

/** The pinned test data's first row: what Test step sends when no run is picked. */
export function pinnedInput(graph: WorkflowGraph | undefined): Record<string, unknown> | undefined {
  const trigger = graph?.nodes.find(n => n.type.startsWith('trigger.'))
  const sample = (trigger?.config as { sample?: unknown } | undefined)?.sample
  const first = Array.isArray(sample) ? sample[0] : null
  return first && typeof first === 'object' && !Array.isArray(first) ? (first as Record<string, unknown>) : undefined
}

/** The input item previews read when no run is picked: the pinned row, else an example row (shown, never sent). */
export function fallbackInput(graph: WorkflowGraph | undefined): Record<string, unknown> {
  if (!graph) return {}
  return pinnedInput(graph) ?? exampleRow(workflowInputs(graph))
}

/**
 * The scope the engine builds for a node, from a sample (contact is masked, env is not shown). `input` is the picked run's
 * trigger data; without a run it is `fallback` (the pinned sample or an example row), so the previews still resolve.
 */
export function scopeOfSample(s: Sample | null, fallback?: Record<string, unknown>): Record<string, unknown> | null {
  if (!s?.context) {
    if (!fallback) return null
    return { input: fallback, json: {}, trigger: { kind: '', data: fallback }, vars: {}, nodes: {}, env: {}, run: {}, recipient: {}, lead: leadSample(fallback), contact: { ...fallback } }
  }
  const input = s.context.trigger?.data ?? {}
  const nodes = s.context.nodes ?? {}
  const prev = s.context.prev ? nodes[s.context.prev] : undefined
  const recipient = s.contact?.phone ? { phone: s.contact.phone, ...(s.contact.language ? { language: s.contact.language } : {}) } : {}
  return {
    input, json: prev && typeof prev === 'object' ? prev : {}, trigger: s.context.trigger, vars: s.context.vars ?? {}, nodes, env: {},
    run: s.run ? { id: s.run.id, source: s.run.source, test: !!s.run.test, startedAt: s.run.startedAt } : {},
    recipient, lead: leadSample({ ...input, ...(s.contact ?? {}) }), contact: { ...input, ...(s.contact ?? {}) },
  }
}

export const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

/** `{{nodes.a.b.0}}` for a text field, `$nodes.a.b[0]` (names with odd characters in backticks) for an expression field. */
export function tokenFor(root: string, segments: readonly (string | number)[], expression: boolean): string {
  if (!expression) return `{{${[root, ...segments].join('.')}}}`
  let out = `$${root}`
  for (const s of segments) out += typeof s === 'number' || /^\d+$/.test(String(s)) ? `[${s}]` : IDENT.test(String(s)) ? `.${s}` : `.\`${s}\``
  return out
}

export interface SchemaRow {
  /** Path from the root, as segments. */
  segments: (string | number)[]
  type: string
  /** A short rendering of a primitive value. */
  preview?: string
  /** How many items an array has, for a translated preview. */
  items?: number
  help?: string
  depth: number
}

const clip = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Field names and types of a value, objects walked to `maxDepth`, arrays by their first item. */
export function schemaRows(value: unknown, maxDepth = 4, segments: (string | number)[] = [], depth = 0, out: SchemaRow[] = []): SchemaRow[] {
  if (Array.isArray(value)) {
    if (segments.length) out.push({ segments, type: 'array', preview: `${value.length} item${value.length === 1 ? '' : 's'}`, items: value.length, depth })
    if (depth < maxDepth && value.length && value[0] && typeof value[0] === 'object') schemaRows(value[0], maxDepth, [...segments, 0], depth + 1, out)
    return out
  }
  if (value && typeof value === 'object') {
    if (segments.length) out.push({ segments, type: 'object', depth })
    if (depth < maxDepth) for (const [k, v] of Object.entries(value as Record<string, unknown>)) schemaRows(v, maxDepth, [...segments, k], depth + 1, out)
    return out
  }
  if (segments.length) out.push({ segments, type: typeOf(value), preview: value == null ? undefined : clip(String(value)), depth })
  return out
}

/** The rows a node that has not run offers, from its manifest `outputs`; `help` gives an output's help in the viewer's language. */
export function specRows(spec: Pick<NodeSpec, 'outputs'> | undefined, help: (output: { key: string; help: string }) => string = o => o.help): SchemaRow[] {
  return (spec?.outputs ?? []).map(o => ({ segments: [o.key], type: o.type ?? 'any', help: help(o), depth: 0 }))
}

export const bytesOf = (v: unknown): number => {
  try {
    return JSON.stringify(v)?.length ?? 0
  } catch {
    return 0
  }
}

/** The text with `token` put at `pos` (the end when pos is missing). */
export function spliceAt(text: string, token: string, pos?: number | null): string {
  const at = pos == null || pos < 0 || pos > text.length ? text.length : pos
  return `${text.slice(0, at)}${token}${text.slice(at)}`
}

/** The expression inside a value that is one `{{= }}`; null for plain text. */
export const exprOf = (v: unknown): string | null => (typeof v === 'string' ? wholeExpression(v) : null)

export const wrapExpr = (expr: string): string => `{{= ${expr} }}`

const FN_NAMES = [...Object.keys(FUNCTIONS), ...'sum count max min average string substring lowercase uppercase length trim contains replace split join number floor ceil round abs map filter reduce keys merge append exists sort distinct now'.split(' ')]

/**
 * Names that complete the `$word` before the caret: scope names and functions for a bare word, node ids after `$nodes.`,
 * and the keys of whatever the path before the last dot resolves to in the scope (or the manifest, for a node not yet run).
 */
export function completionsFor(before: string, scope: Record<string, unknown> | null, nodeKeys: Record<string, string[]> = {}): string[] {
  const m = /\$[A-Za-z0-9_.]*$/.exec(before)
  if (!m) return []
  const parts = m[0].slice(1).split('.')
  const last = parts.pop() ?? ''
  const starts = (names: Iterable<string>) => [...new Set(names)].filter(n => n.toLowerCase().startsWith(last.toLowerCase()) && n !== last).slice(0, 12)
  if (!parts.length) return starts([...SCOPE_NAMES, ...FN_NAMES]).map(n => `$${n}`)
  const head = parts[0]
  const here = scope ? resolvePath(scope, parts.join('.')) : undefined
  const keys = new Set<string>()
  if (here && typeof here === 'object' && !Array.isArray(here)) Object.keys(here).forEach(k => keys.add(k))
  if (head === 'nodes') {
    if (parts.length === 1) Object.keys(nodeKeys).forEach(k => keys.add(k))
    else if (parts.length === 2) (nodeKeys[parts[1]] ?? []).forEach(k => keys.add(k))
  }
  return starts(keys)
}
