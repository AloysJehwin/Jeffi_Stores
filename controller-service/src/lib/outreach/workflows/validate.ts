import { INPUT_FIELD_TYPES, INPUT_NAME, parseInputs, SCHEMA_TRIGGERS, subjectInput } from './inputs'
import { CHECKS, empty, hasTemplate } from './library/checks'
import { hooksOf, keepsSecrets, secretFieldsOf } from './library/hooks'
import { attachableAs, nodePorts, nodeSpec, nodeWaits, visibleFields, WORKFLOW_TOOL_EXCLUDE, type FieldSpec } from './node-manifest'
import { specNeedsContact } from './node-manifest/types'
import { parallelIssues, parallelWarnings } from './parallel'
import { templatePaths } from './template'
import { messageIssues, type TemplateSlots } from './message-checks'
import { approvalWarnings, type WaApprovals } from './approval-checks'
import { checkExpression, collectExpressions } from './expr'
import { usesFromAI } from './expr/from-ai'
import { TOOL_MANIFEST } from '../agent/tool-manifest'
import { subNodes } from './attach'
import { nodeToolName } from './node-tool-spec'
import { TOOL_NAME } from './node-manifest/attach'
import { EDGE_KINDS, edgeKind, isMainEdge, NODE_ON_ERROR, type EdgeKind, type GraphIssue, type GraphValidation, type WorkflowGraph, type WorkflowNode } from './types'

// Static checks on a graph, shared by the editor (live) and the server (publish, activate). Generic: per-type rules
// live in library/checks.

export interface ValidateOptions {
  toolNames?: string[]
  /** The chosen templates' values (template-slots.ts): without them, unfilled ones are not flagged. */
  templates?: TemplateSlots
  /** The numbers and where each WhatsApp template is approved (wa-approvals.ts): without them, sends are not checked. */
  approvals?: WaApprovals
}

function checkField(node: WorkflowNode, f: FieldSpec, errors: GraphIssue[], opts: ValidateOptions) {
  const v = node.config?.[f.key]
  const err = (message: string) => errors.push({ nodeId: node.id, field: f.key, message })
  if (empty(v)) {
    // A default fills an empty field when the node runs (engine.ts), so only a field without one is missing.
    if (f.required && f.default === undefined) err(`${f.label} is required`)
    return
  }
  // Any field may be an expression (Fixed / Expression in the editor): a typed one is checked when it renders.
  if (typeof v === 'string' && hasTemplate(v) && ['number', 'minutes', 'boolean', 'select', 'multiselect'].includes(f.kind)) return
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
    case 'params':
    case 'collection':
      if (!hasTemplate(v) && (typeof v !== 'object' || Array.isArray(v))) err(`${f.label} must be name and value pairs`)
      break
    case 'fixed_collection':
    case 'output_fields':
      if (!hasTemplate(v) && !Array.isArray(v)) err(`${f.label} must be a list`)
      else if (f.kind === 'output_fields' && Array.isArray(v) && v.some(r => !r || typeof r !== 'object' || typeof (r as { name?: unknown }).name !== 'string' || !(r as { name: string }).name.trim())) err(`${f.label}: every field needs a name`)
      break
    case 'json':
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

/** Retry, time limit, turned off and pinned output (infra/docs/plans/WORKFLOWS_UPGRADE.md). */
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
  const mb = n.settings?.maxBlockedMinutes
  if (mb !== undefined && !int(mb, 1, 43_200)) err('settings.maxBlockedMinutes', 'The longest hold-back must be 1 to 43200 minutes')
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

const SUB_KINDS = EDGE_KINDS.filter((k): k is Exclude<EdgeKind, 'main'> => k !== 'main')
const ATTACH_TO = { agent: 'a call', tool: 'an agent', stt: 'a call', tts: 'a call', model: 'an agent', memory: 'an agent', output: 'an agent' } as const
const KIND_NAME = { agent: 'an agent', tool: 'a tool', stt: 'speech-to-text', tts: 'text-to-speech', model: 'a chat model', memory: 'a memory', output: 'a structured output' } as const

/** Steps hung on a parent instead of running in the flow (a service node as an agent's tool, the AI Agent as a call's brain), by edge kind. */
const attachedSteps = (graph: WorkflowGraph, byId: Map<string, WorkflowNode>, kind?: Exclude<EdgeKind, 'main'>): Set<string> =>
  new Set(graph.edges.filter(e => !isMainEdge(e) && (!kind || edgeKind(e) === kind)).map(e => e.from).filter(id => { const s = nodeSpec(byId.get(id)?.type ?? ''); return !!s && !s.subNode }))

/** Sub-nodes: each edge goes from a node of that kind, by its kind, into a node with a slot for it; names are unique per agent. */
function subNodeIssues(graph: WorkflowGraph, byId: Map<string, WorkflowNode>, errors: GraphIssue[]) {
  const err = (nodeId: string, message: string, field?: string) => errors.push({ nodeId, ...(field ? { field } : {}), message })
  const parentOf = new Map<string, number>()
  const children = new Map<string, number>()
  for (const e of graph.edges) {
    if (isMainEdge(e)) continue
    const from = byId.get(e.from)
    const to = byId.get(e.to)
    const kind = edgeKind(e) as Exclude<EdgeKind, 'main'>
    if (!from || !to || !(kind in KIND_NAME)) continue
    const fs = nodeSpec(from.type)
    const ts = nodeSpec(to.type)
    if (!fs || !ts) continue
    if (!attachableAs(fs, from.config ?? {}, kind)) err(from.id, fs.usableAsTool && kind === 'tool' ? `${fs.label} cannot be a tool with this operation` : `${fs.label} cannot be attached as ${KIND_NAME[kind]}`)
    else if (e.fromPort !== kind) err(from.id, `${fs.label} attaches by its "${kind}" connection`)
    else if (ts.slots?.[kind] === undefined) err(to.id, `${ts.label} cannot take ${KIND_NAME[kind]}`)
    else {
      const key = `${to.id}\u0000${kind}`
      children.set(key, (children.get(key) ?? 0) + 1)
      const cap = ts.slots[kind]
      if (typeof cap === 'number' && children.get(key)! > cap) err(to.id, `${ts.label} takes ${cap === 1 ? 'one' : cap} ${kind === 'stt' || kind === 'tts' ? KIND_NAME[kind] : `${kind}${cap === 1 ? '' : 's'}`}`)
    }
    parentOf.set(from.id, (parentOf.get(from.id) ?? 0) + 1)
    if (parentOf.get(from.id)! > 1) err(from.id, 'This can be attached to only one parent')
  }
  for (const n of graph.nodes) {
    const spec = nodeSpec(n.type)
    if (!spec?.subNode) continue
    if (!parentOf.has(n.id)) err(n.id, `Attach this to ${ATTACH_TO[spec.subNode]}`)
  }
  // Tool names: unique per agent. A custom tool never takes a catalog name (the catalog tools keep theirs); a service node may,
  // as the upgrade of a catalog tool does so a skill's prompt still calls it by that name, unless the tool is in every session.
  for (const agent of graph.nodes.filter(n => nodeSpec(n.type)?.slots?.tool !== undefined)) {
    const seen = new Set<string>()
    for (const t of subNodes(graph, agent.id, 'tool')) {
      const spec = nodeSpec(t.type)!
      const service = !spec.subNode
      const custom = !spec.builtinTool && !service
      const name = service ? nodeToolName(t) : spec.builtinTool ?? (typeof t.config?.name === 'string' ? t.config.name.trim() : '')
      if (!name) continue
      if (custom && !TOOL_NAME.test(name)) err(t.id, 'The name uses letters, numbers and _, starts with a lowercase letter and is 2 to 40 characters', 'name')
      else if (Object.prototype.hasOwnProperty.call(TOOL_MANIFEST, name) && (custom || (service && TOOL_MANIFEST[name].mandatory))) err(t.id, `"${name}" is the name of a built-in tool; pick another`, custom ? 'name' : 'toolName')
      else if (seen.has(name)) err(t.id, `Another tool under this agent is already called "${name}"`, custom ? 'name' : service ? 'toolName' : undefined)
      seen.add(name)
    }
  }
}

/**
 * A field of an items (n8n core) node: required, and the simple kinds when they hold a fixed value. An n8n expression ('=…')
 * is checked when it runs; structured kinds (assignments, filters, wrapped collections, code) are read by the node itself.
 */
function checkItemsField(node: WorkflowNode, f: FieldSpec, errors: GraphIssue[]) {
  const v = node.config?.[f.key]
  const err = (message: string) => errors.push({ nodeId: node.id, field: f.key, message })
  if (empty(v)) {
    if (f.required && f.default === undefined) err(`${f.label} is required`)
    return
  }
  if (typeof v === 'string' && (v.startsWith('=') || hasTemplate(v))) return
  if (f.kind === 'number' && !Number.isFinite(typeof v === 'number' ? v : Number(v))) err(`${f.label} must be a number`)
  else if (f.kind === 'boolean' && typeof v !== 'boolean') err(`${f.label} must be true or false`)
  else if (f.kind === 'select' && f.options && !f.options.some(o => o.value === v)) err(`${f.label} has an unknown value`)
}

/** The input slots of a node on the items engine: a Merge has input1..N, everything else one. */
const itemsInputs = (n: WorkflowNode): string[] => {
  const spec = nodeSpec(n.type)
  const ins = spec?.inputs
  return typeof ins === 'function' ? ins(n.config ?? {}) : Array.isArray(ins) ? [...ins] : ['main']
}

/**
 * n8n rules for an items graph: one or more triggers, several wires may leave one output, multi-input nodes are wired by
 * slot, and nodes off every trigger's path only warn (n8n simply never runs them).
 */
function validateItemsGraph(graph: WorkflowGraph, opts: ValidateOptions): GraphValidation {
  const errors: GraphIssue[] = []
  const warnings: GraphIssue[] = []
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const byId = new Map<string, WorkflowNode>()
  const names = new Map<string, string>()
  for (const n of nodes) {
    if (byId.has(n.id)) errors.push({ nodeId: n.id, message: `Two nodes share the id ${n.id}` })
    byId.set(n.id, n)
    const name = (n.label ?? '').trim() || n.id
    if (names.has(name)) errors.push({ nodeId: n.id, message: `Two nodes are called "${name}"; $('${name}') needs one` })
    names.set(name, n.id)
  }
  const triggers = nodes.filter(n => nodeSpec(n.type)?.trigger && !n.disabled)
  if (!triggers.length) errors.push({ nodeId: null, message: 'Add a trigger: a workflow starts from one' })
  for (const n of nodes) {
    const spec = nodeSpec(n.type)
    if (!spec) {
      errors.push({ nodeId: n.id, message: `Unknown node type ${n.type}` })
      continue
    }
    if (n.disabled) continue
    for (const f of visibleFields(spec, n.config ?? {})) (spec.items ? checkItemsField(n, f, errors) : checkField(n, f, errors, opts))
    for (const i of CHECKS[n.type]?.(n, { nodes, edges }) ?? []) (i.level === 'error' ? errors : warnings).push({ nodeId: n.id, ...(i.field ? { field: i.field } : {}), message: i.message })
  }
  const out = new Map<string, string[]>()
  for (const e of edges) {
    const from = byId.get(e.from)
    const to = byId.get(e.to)
    if (!from || !to) {
      errors.push({ nodeId: from ? e.from : to ? e.to : null, message: 'A connection points at a node that is not there' })
      continue
    }
    if (!isMainEdge(e)) continue
    const fspec = nodeSpec(from.type)
    if (!fspec || fspec.subNode) continue
    const ports = nodePorts(from)
    if (!ports.includes(e.fromPort)) errors.push({ nodeId: from.id, message: `${from.label?.trim() || fspec.label} has no output called "${e.fromPort}"` })
    if (nodeSpec(to.type)?.trigger) errors.push({ nodeId: to.id, message: 'Nothing can lead into a trigger' })
    const slots = itemsInputs(to)
    if (e.toPort && !slots.includes(e.toPort)) errors.push({ nodeId: to.id, message: `${to.label?.trim() || nodeSpec(to.type)?.label || to.type} has no input called "${e.toPort}"` })
    out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  }
  subNodeIssues({ nodes, edges }, byId, errors)
  const messages = messageIssues({ nodes, edges }, opts.templates)
  errors.push(...messages.errors)
  warnings.push(...messages.warnings)
  warnings.push(...approvalWarnings({ nodes, edges }, opts.approvals))
  const seen = new Set(triggers.map(t => t.id))
  const stack = [...seen]
  while (stack.length) for (const to of out.get(stack.pop()!) ?? []) if (!seen.has(to)) (seen.add(to), stack.push(to))
  for (const kind of SUB_KINDS) for (const e of edges) if (edgeKind(e) === kind && seen.has(e.to)) seen.add(e.from)
  for (const n of nodes) if (!seen.has(n.id) && nodeSpec(n.type) && !nodeSpec(n.type)!.subNode && !n.disabled) warnings.push({ nodeId: n.id, message: 'No trigger leads here, so this node never runs' })
  return { ok: errors.length === 0, errors, warnings }
}

export function validateGraph(graph: WorkflowGraph, opts: ValidateOptions = {}): GraphValidation {
  if (graph?.engine === 'items') return validateItemsGraph(graph, opts)
  const errors: GraphIssue[] = []
  const warnings: GraphIssue[] = []
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const whole: WorkflowGraph = { nodes, edges }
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
    // Only the fields that show for this resource and operation are checked (a hidden required field is not missing).
    for (const f of visibleFields(spec, n.config ?? {})) (spec.items ? checkItemsField(n, f, errors) : checkField(n, f, errors, opts))
    for (const i of CHECKS[n.type]?.(n, { nodes, edges }) ?? []) (i.level === 'error' ? errors : warnings).push({ nodeId: n.id, ...(i.field ? { field: i.field } : {}), message: i.message })
    checkExtras(n, errors, warnings)
  }

  const out = new Map<string, WorkflowGraph['edges']>()
  const used = new Set<string>()
  const asTools = attachedSteps({ nodes, edges }, byId)
  const toolSteps = attachedSteps({ nodes, edges }, byId, 'tool')
  for (const e of edges) {
    const from = byId.get(e.from)
    const to = byId.get(e.to)
    if (!from || !to) {
      errors.push({ nodeId: from ? e.from : to ? e.to : null, message: `A connection points at a node that is not there` })
      continue
    }
    const spec = nodeSpec(from.type)
    if (!spec) continue
    // Sub-node edges are checked in subNodeIssues; they carry no run.
    if (!isMainEdge(e)) continue
    if (spec.subNode || nodeSpec(to.type)?.subNode || asTools.has(from.id) || asTools.has(to.id)) {
      const sub = spec.subNode || asTools.has(from.id)
      errors.push({ nodeId: sub ? from.id : to.id, message: 'An attached node has no exits or entries of its own: attach it by its top connection' })
      continue
    }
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

  subNodeIssues(whole, byId, errors)
  const messages = messageIssues(whole, opts.templates)
  errors.push(...messages.errors)
  warnings.push(...messages.warnings)
  warnings.push(...approvalWarnings(whole, opts.approvals))
  // $fromAI is filled only when the agent calls the node as its tool; anywhere else it gives its default.
  for (const n of nodes) if (!toolSteps.has(n.id) && usesFromAI(n.config ?? {})) warnings.push({ nodeId: n.id, message: 'Fields "defined by the model" are filled only when this node is an agent’s tool; here they use their default' })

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

  // A node with no connection at all, the trigger too (a lone trigger in a new workflow is fine). An unattached sub-node is told where to attach above.
  const linked = new Set(edges.flatMap(e => [e.from, e.to]))
  const loose = new Set(nodes.length > 1 ? nodes.filter(n => !linked.has(n.id) && !nodeSpec(n.type)?.subNode).map(n => n.id) : [])
  for (const id of loose) errors.push({ nodeId: id, message: 'This node is not connected to anything' })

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
    // A sub-node is reached through its parent: an agent under a reached call, its tools under that agent. Unattached ones are reported above.
    for (const kind of SUB_KINDS) for (const e of edges) if (edgeKind(e) === kind && seen.has(e.to)) seen.add(e.from)
    for (const n of nodes) if (!seen.has(n.id) && !loose.has(n.id) && nodeSpec(n.type) && !nodeSpec(n.type)!.subNode) errors.push({ nodeId: n.id, message: 'This node is not connected to the trigger' })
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
  const free = new Set(nodes.filter(n => nodeSpec(n.type) && !nodeWaits(nodeSpec(n.type)!, n.config ?? {}) && !hooksOf(n.type).bounded).map(n => n.id))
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
