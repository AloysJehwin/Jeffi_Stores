import { nodePorts, nodeSpec, WORKFLOW_TOOL_EXCLUDE, type FieldSpec } from './node-manifest'
import type { GraphIssue, GraphValidation, WorkflowGraph, WorkflowNode } from './types'

// Static checks on a graph, shared by the editor (live) and the server (publish, activate). Import-free apart from
// types and the manifest.

const empty = (v: unknown): boolean => {
  if (v == null) return true
  if (typeof v === 'string') return v.trim() === ''
  if (Array.isArray(v)) return v.length === 0 || v.every(x => typeof x === 'string' && x.trim() === '')
  if (typeof v === 'object') return Object.keys(v as object).length === 0
  return false
}

const hasTemplate = (v: unknown) => typeof v === 'string' && /\{\{/.test(v)

function checkField(node: WorkflowNode, f: FieldSpec, errors: GraphIssue[], opts: { toolNames?: string[] }) {
  const v = node.config?.[f.key]
  const err = (message: string) => errors.push({ nodeId: node.id, field: f.key, message })
  if (empty(v)) {
    // A default fills an empty field when the node runs (engine.ts), so only a field without one is missing.
    if (f.required && f.default === undefined) err(`${f.label} is required`)
    return
  }
  switch (f.kind) {
    case 'number':
    case 'minutes': {
      const n = typeof v === 'number' ? v : Number(v)
      if (!Number.isFinite(n) || n < 0) err(`${f.label} must be a number of zero or more`)
      break
    }
    case 'boolean':
      if (typeof v !== 'boolean') err(`${f.label} must be yes or no`)
      break
    case 'select':
    case 'event':
      if (f.options && !hasTemplate(v) && !f.options.some(o => o.value === v)) err(`${f.label} has an unknown value`)
      break
    case 'labels':
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) err(`${f.label} must be a list of words`)
      break
    case 'args':
      if (typeof v !== 'object' || Array.isArray(v)) err(`${f.label} must be name and value pairs`)
      break
    case 'tool':
      if (typeof v === 'string') {
        if (WORKFLOW_TOOL_EXCLUDE.includes(v)) err(`The tool ${v} cannot run in a workflow`)
        else if (opts.toolNames && !opts.toolNames.includes(v)) err(`Unknown tool ${v}`)
      }
      break
    default:
      if (typeof v !== 'string') err(`${f.label} must be text`)
  }
}

export function validateGraph(graph: WorkflowGraph, opts: { toolNames?: string[] } = {}): GraphValidation {
  const errors: GraphIssue[] = []
  const warnings: GraphIssue[] = []
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const byId = new Map<string, WorkflowNode>()

  for (const n of nodes) {
    if (byId.has(n.id)) errors.push({ nodeId: n.id, message: `Two nodes share the id ${n.id}` })
    byId.set(n.id, n)
  }

  const triggers = nodes.filter(n => nodeSpec(n.type)?.trigger)
  if (triggers.length === 0) errors.push({ nodeId: null, message: 'Add a trigger: every workflow starts with exactly one' })
  if (triggers.length > 1) for (const t of triggers) errors.push({ nodeId: t.id, message: 'Only one trigger is allowed' })

  for (const n of nodes) {
    const spec = nodeSpec(n.type)
    if (!spec) {
      errors.push({ nodeId: n.id, message: `Unknown node type ${n.type}` })
      continue
    }
    for (const f of spec.fields) checkField(n, f, errors, opts)
    if (n.type === 'http.request') {
      const url = n.config?.url
      if (typeof url === 'string' && url.trim() && !hasTemplate(url) && !/^https:\/\//i.test(url.trim())) errors.push({ nodeId: n.id, field: 'url', message: 'Only https URLs are allowed' })
    }
    if (n.type === 'logic.switch' || n.type === 'ai.classify') {
      const key = n.type === 'logic.switch' ? 'cases' : 'labels'
      const list = n.config?.[key]
      if (Array.isArray(list)) {
        const seen = new Set<string>()
        for (const x of list) {
          const t = typeof x === 'string' ? x.trim() : ''
          if (t && seen.has(t)) errors.push({ nodeId: n.id, field: key, message: `"${t}" is listed twice` })
          seen.add(t)
        }
      }
    }
  }

  const out = new Map<string, WorkflowGraph['edges']>()
  const used = new Set<string>()
  for (const e of edges) {
    const from = byId.get(e.from)
    const to = byId.get(e.to)
    if (!from || !to) {
      errors.push({ nodeId: from ? e.from : to ? e.to : null, message: `A connection points at a node that is not there` })
      continue
    }
    const spec = nodeSpec(from.type)
    if (!spec) continue
    const ports = nodePorts(from)
    if (ports.length === 0) errors.push({ nodeId: from.id, message: `${spec.label} ends the run and has no exits` })
    else if (!ports.includes(e.fromPort)) errors.push({ nodeId: from.id, message: `${spec.label} has no exit called "${e.fromPort}"` })
    const key = `${e.from}\u0000${e.fromPort}`
    if (used.has(key)) errors.push({ nodeId: from.id, message: `Two connections leave the "${e.fromPort}" exit; use a Switch or an If to branch` })
    used.add(key)
    if (nodeSpec(to.type)?.trigger) errors.push({ nodeId: to.id, message: 'Nothing can lead back into the trigger' })
    const list = out.get(e.from) ?? []
    list.push(e)
    out.set(e.from, list)
  }

  // Reachability from the trigger.
  if (triggers.length === 1) {
    const seen = new Set<string>([triggers[0].id])
    const stack = [triggers[0].id]
    while (stack.length) {
      for (const e of out.get(stack.pop()!) ?? []) {
        if (!seen.has(e.to)) {
          seen.add(e.to)
          stack.push(e.to)
        }
      }
    }
    for (const n of nodes) if (!seen.has(n.id) && nodeSpec(n.type)) errors.push({ nodeId: n.id, message: 'This node is not connected to the trigger' })
  }

  // Unconnected error and timeout exits are allowed (the run just ends) but worth a look.
  for (const n of nodes) {
    if (!nodeSpec(n.type)) continue
    for (const port of nodePorts(n)) {
      if ((port === 'error' || port === 'timeout' || port === 'failed') && !used.has(`${n.id}\u0000${port}`)) warnings.push({ nodeId: n.id, message: `The "${port}" exit goes nowhere; the run will end there` })
    }
  }

  // A cycle is fine only when it passes a node that waits; a cycle among non-waiting nodes would spin.
  const free = new Set(nodes.filter(n => nodeSpec(n.type) && !nodeSpec(n.type)!.waits).map(n => n.id))
  const color = new Map<string, 0 | 1 | 2>()
  let reported = false
  const visit = (id: string): void => {
    color.set(id, 1)
    for (const e of out.get(id) ?? []) {
      if (!free.has(e.to) || reported) continue
      const c = color.get(e.to) ?? 0
      if (c === 1) {
        reported = true
        errors.push({ nodeId: e.to, message: 'This loop never waits. Add a Delay or a wait step inside it' })
      } else if (c === 0) visit(e.to)
    }
    color.set(id, 2)
  }
  for (const id of free) if (!color.get(id) && !reported) visit(id)

  return { ok: errors.length === 0, errors, warnings }
}
