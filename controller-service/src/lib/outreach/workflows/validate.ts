import { INPUT_FIELD_TYPES, INPUT_NAME, parseInputs, SCHEMA_TRIGGERS, subjectInput } from './inputs'
import { CHECKS, empty, hasTemplate } from './library/checks'
import { hooksOf, keepsSecrets, secretFieldsOf } from './library/hooks'
import { nodePorts, nodeSpec, WORKFLOW_TOOL_EXCLUDE, type FieldSpec } from './node-manifest'
import { specNeedsContact } from './node-manifest/types'
import { parallelIssues, parallelWarnings } from './parallel'
import { templatePaths } from './template'
import { checkExpression, collectExpressions } from './expr'
import { NODE_ON_ERROR, type GraphIssue, type GraphValidation, type WorkflowGraph, type WorkflowNode } from './types'

// Static checks on a graph, shared by the editor (live) and the server (publish, activate). Generic: per-type rules
// live in library/checks.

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
    case 'mapping':
    case 'workflow_inputs':
      if (typeof v !== 'object' || Array.isArray(v)) err(`${f.label} must be name and value pairs`)
      break
    case 'inputs':
      // The schema itself is checked in inputsIssues.
      if (!Array.isArray(v)) err(`${f.label} must be a list`)
      break
    case 'agents':
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) err(`${f.label} must be a list of agents`)
      break
    case 'workflows':
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) err(`${f.label} must be a list of workflows`)
      break
    case 'connection':
      if (typeof v !== 'string') err(`${f.label} must be a connection`)
      break
    case 'conditions':
      // WP2.2: rows of { field, op, value }; library/checks checks each row.
      if (!Array.isArray(v) && !hasTemplate(v)) err(`${f.label} must be a list of conditions`)
      break
    case 'multiselect':
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) err(`${f.label} must be a list of choices`)
      else if (f.options && v.some(x => !f.options!.some(o => o.value === x))) err(`${f.label} has an unknown choice`)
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

/** Retry, time limit, turned off and pinned output (docs/plans/WORKFLOWS_UPGRADE.md). */
function checkExtras(n: WorkflowNode, errors: GraphIssue[], warnings: GraphIssue[]) {
  const spec = nodeSpec(n.type)
  if (!spec) return
  const err = (field: string, message: string) => errors.push({ nodeId: n.id, field, message })
  const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
  if (spec.trigger) {
    if (n.settings && Object.keys(n.settings).length) err('settings', 'A trigger has no retry or time limit')
    if (n.disabled) err('disabled', 'A trigger cannot be turned off; pause the workflow instead')
    if (n.pinned) err('pinned', 'A trigger cannot have a pinned output')
    return
  }
  const r = n.settings?.retry
  if (r) {
    if (!int(r.maxAttempts, 2, 10)) err('settings.retry', 'Tries must be a whole number from 2 to 10')
    if (!int(r.delaySeconds, 1, 86_400)) err('settings.retry', 'The wait between tries must be 1 to 86400 seconds')
    if (!nodePorts(n).some(p => p === 'error' || p === 'failed')) warnings.push({ nodeId: n.id, message: 'Retry runs again only when the node fails; this node fails only by failing the run' })
  }
  const t = n.settings?.timeoutSeconds
  if (t !== undefined && !int(t, 1, 600)) err('settings.timeoutSeconds', 'The time limit must be 1 to 600 seconds')
  const oe = n.settings?.onError
  if (oe !== undefined && !(NODE_ON_ERROR as readonly string[]).includes(oe)) err('settings.onError', 'On error must be stop, continue or errorOutput')
  else if (oe === 'continue' && !nodePorts(n).some(p => p !== 'error' && p !== 'failed' && p !== 'timeout')) err('settings.onError', 'This node has no regular exit to continue by')
  if (n.pinned && !nodePorts(n).includes(n.pinned.port)) err('pinned', `The pinned output leaves by "${n.pinned.port}", which this node does not have; unpin it`)
  if (n.disabled) warnings.push({ nodeId: n.id, message: 'This node is turned off: runs skip it' })
}

/** A trigger's input schema: names, types, select options, and the phone the run is about. */
function inputsIssues(n: WorkflowNode, errors: GraphIssue[]) {
  const err = (field: string, message: string) => errors.push({ nodeId: n.id, field, message })
  const list = n.config?.inputs
  if (Array.isArray(list)) {
    const seen = new Set<string>()
    for (const x of list as { name?: unknown; type?: unknown; options?: unknown; description?: unknown }[]) {
      const name = typeof x?.name === 'string' ? x.name.trim() : ''
      if (!INPUT_NAME.test(name)) err('inputs', `An input name uses letters, numbers and _, and starts with a letter (got "${name}")`)
      else if (seen.has(name)) err('inputs', `The input "${name}" is listed twice`)
      else if (!(INPUT_FIELD_TYPES as readonly string[]).includes(x?.type as string)) err('inputs', `The input "${name}" has an unknown type`)
      else if (x.type === 'select' && (!Array.isArray(x.options) || x.options.filter(o => typeof o === 'string' && o.trim()).length === 0 || x.options.length > 50)) err('inputs', `The input "${name}" needs 1 to 50 choices`)
      if (typeof x?.description === 'string' && x.description.length > 200) err('inputs', `The description of "${name}" is at most 200 characters`)
      seen.add(name)
    }
    const subject = n.config?.subject
    if (typeof subject === 'string' && subject.trim() && !(list as { name?: unknown; type?: unknown }[]).some(x => x?.name === subject.trim() && x?.type === 'phone')) err('subject', 'Run is about must be one of the phone inputs')
  }
}

/** Reads the path after `input.` or `trigger.data.` of every template in a node's config. */
function usedInputs(config: Record<string, unknown> | undefined): Set<string> {
  const out = new Set<string>()
  for (const p of templatePaths(config ?? {})) {
    const seg = p.split('.')
    if (seg[0] === 'input' && seg[1]) out.add(seg[1])
    else if (seg[0] === 'trigger' && seg[1] === 'data' && seg[2]) out.add(seg[2])
  }
  return out
}

/** `{{contact.…}}` and `$contact` still work as an alias of the input; new graphs should use input. */
function usesContact(config: Record<string, unknown> | undefined): boolean {
  for (const p of templatePaths(config ?? {})) if (p.split('.')[0] === 'contact') return true
  for (const [key, v] of Object.entries(config ?? {})) for (const { expr } of collectExpressions(v, key)) if (/\$contact\b/.test(expr)) return true
  return false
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
    for (const i of CHECKS[n.type]?.(n, { nodes, edges }) ?? []) (i.level === 'error' ? errors : warnings).push({ nodeId: n.id, ...(i.field ? { field: i.field } : {}), message: i.message })
    checkExtras(n, errors, warnings)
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

  // The trigger's input schema (checks a), and who the run is about (b).
  for (const t of triggers) if ((SCHEMA_TRIGGERS as readonly string[]).includes(t.type)) inputsIssues(t, errors)
  if (triggers.length === 1) {
    const t = triggers[0]
    const tspec = nodeSpec(t.type)!
    // A trigger flagged needsContact: false has no run phone unless it declares one; manual and webhook fall back to the suggested phone input.
    const declaredPhone = parseInputs(t.config?.inputs).some(i => i.type === 'phone')
    const named = typeof t.config?.phonePath === 'string' && t.config.phonePath.trim() !== ''
    const subject = tspec.needsContact === false ? declaredPhone : hooksOf(t.type).noSubject ? named || subjectInput({ nodes, edges }) !== null : true
    if (!subject) {
      for (const n of nodes) {
        const spec = nodeSpec(n.type)
        if (spec && specNeedsContact(spec) && empty(n.config?.to)) errors.push({ nodeId: n.id, field: 'to', message: `${n.label?.trim() || spec.label}: set To, or add a phone input to the trigger and pick it under 'Run is about'` })
      }
    }
    // (c) an input the trigger does not declare reads empty.
    const declared = Array.isArray(t.config?.inputs) ? (t.config!.inputs as { name?: unknown }[]).map(x => String(x?.name ?? '').trim()).filter(Boolean) : []
    if (declared.length) {
      for (const n of nodes) {
        if (n.id === t.id || !nodeSpec(n.type)) continue
        for (const x of usedInputs(n.config)) if (!declared.includes(x)) warnings.push({ nodeId: n.id, message: `{{input.${x}}} is not an input of this workflow, so it will be empty` })
      }
    }
  }

  // (d) contact.* is the old name of the input.
  for (const n of nodes) if (nodeSpec(n.type) && usesContact(n.config)) warnings.push({ nodeId: n.id, message: 'contact.* is deprecated: use input.*' })

  // Do at once / Merge: structured fork and join, nothing crossing between branches.
  errors.push(...parallelIssues({ nodes, edges }))
  warnings.push(...parallelWarnings({ nodes, edges }))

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

  // Unconnected error and timeout exits are allowed but worth a look: an error exit that leads nowhere fails the run.
  for (const n of nodes) {
    if (!nodeSpec(n.type)) continue
    for (const port of nodePorts(n)) {
      if (used.has(`${n.id}\u0000${port}`)) continue
      if (port === 'error' || port === 'failed') warnings.push({ nodeId: n.id, message: `The "${port}" exit goes nowhere; the run will fail there` })
      else if (port === 'timeout') warnings.push({ nodeId: n.id, message: `The "${port}" exit goes nowhere; the run will end there` })
    }
  }

  // References that can only render empty: a node not in the graph (renamed or deleted), a secret outside HTTP headers.
  for (const n of nodes) {
    if (!nodeSpec(n.type)) continue
    const gone = new Set<string>()
    let secretHere = false
    for (const [key, v] of Object.entries(n.config ?? {})) {
      for (const p of templatePaths(v)) {
        const [root, id] = p.split('.')
        if (root === 'nodes' && id && id !== 'last_reply' && !byId.has(id)) gone.add(id)
        if (root === 'secrets' && !(keepsSecrets(n.type) && (key === 'headers' || secretFieldsOf(n.type).includes(key)))) secretHere = true
      }
    }
    for (const id of gone) warnings.push({ nodeId: n.id, message: `{{nodes.${id}}} is not a node in this workflow, so it will be empty` })
    if (secretHere) warnings.push({ nodeId: n.id, message: '{{secrets.*}} works only in HTTP request headers and the secret fields of the Slack, Discord, Teams, Telegram and Sheets nodes; here it will be empty' })
  }

  // {{= }} expressions: a syntax error or an unknown $name stops publishing; reported with the field.
  for (const n of nodes) {
    if (!nodeSpec(n.type)) continue
    for (const [key, v] of Object.entries(n.config ?? {})) {
      const seen = new Set<string>()
      for (const { expr } of collectExpressions(v, key)) {
        if (seen.has(expr)) continue
        seen.add(expr)
        const c = checkExpression(expr)
        if (!c.ok) errors.push({ nodeId: n.id, field: key, message: `Expression {{= ${expr} }}: ${c.error}` })
        else if (c.unknown.length) errors.push({ nodeId: n.id, field: key, message: `Expression {{= ${expr} }} uses ${c.unknown.join(', ')}, which is not a name or function here` })
      }
    }
  }

  // A cycle is fine only when it passes a node that waits or a For each (which ends after its items); any other would spin.
  const free = new Set(nodes.filter(n => nodeSpec(n.type) && !nodeSpec(n.type)!.waits && !hooksOf(n.type).bounded).map(n => n.id))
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
