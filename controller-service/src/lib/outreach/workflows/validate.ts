import { evalMath } from './nodes/math'
import { nodePorts, nodeSpec, WORKFLOW_TOOL_EXCLUDE, type FieldSpec } from './node-manifest'
import { CONDITION_OPS } from './node-manifest/lists'
import { CALLABLE_INPUT_TYPES, INPUT_NAME } from './node-manifest/callable'
import { specNeedsContact } from './node-manifest/types'
import { parallelIssues, parallelWarnings } from './parallel'
import { templatePaths } from './template'
import { checkExpression, collectExpressions } from './expr'
import { NODE_ON_ERROR, type GraphIssue, type GraphValidation, type WorkflowGraph, type WorkflowNode } from './types'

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
    case 'mapping':
    case 'workflow_inputs':
      if (typeof v !== 'object' || Array.isArray(v)) err(`${f.label} must be name and value pairs`)
      break
    case 'inputs': {
      // WP2.4: a callable workflow's declared inputs.
      if (!Array.isArray(v)) return err(`${f.label} must be a list`)
      const seen = new Set<string>()
      for (const x of v as { name?: unknown; type?: unknown }[]) {
        const name = typeof x?.name === 'string' ? x.name.trim() : ''
        if (!INPUT_NAME.test(name)) err(`An input name uses letters, numbers and _, and starts with a letter (got "${name}")`)
        else if (seen.has(name)) err(`The input "${name}" is listed twice`)
        else if (!CALLABLE_INPUT_TYPES.includes(x?.type as (typeof CALLABLE_INPUT_TYPES)[number])) err(`The input "${name}" has an unknown type`)
        seen.add(name)
      }
      break
    }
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
      // WP2.2: rows of { field, op, value }; checkNode checks each row.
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

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const EVENT_NAME = /^[A-Za-z0-9_.-]{1,60}$/
const EVENT_NAME_HELP = 'An event name uses letters, numbers, dots, dashes and underscores'
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean) : [])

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

/** Checks for the newer nodes whose config can be wrong in ways a field kind cannot say. */
function checkNode(n: WorkflowNode, errors: GraphIssue[], warnings: GraphIssue[]) {
  const c = n.config ?? {}
  const err = (field: string, message: string) => errors.push({ nodeId: n.id, field, message })
  const dupes = (list: string[], field: string, ci = false) => {
    const seen = new Set<string>()
    for (const t of list) {
      const k = ci ? t.toLowerCase() : t
      if (seen.has(k)) err(field, `"${t}" is listed twice`)
      seen.add(k)
    }
  }
  switch (n.type) {
    case 'agent.router': {
      const a = strings(c.agents)
      dupes(a, 'agents')
      if (a.length > 8) err('agents', 'A supervisor picks from up to 8 agents')
      if (a.length === 1) warnings.push({ nodeId: n.id, field: 'agents', message: 'One agent leaves nothing to choose; use an AI agent node' })
      break
    }
    case 'agent.team': {
      const a = strings(c.agents)
      dupes(a, 'agents')
      if (a.length > 5) err('agents', 'A team has up to 5 agents')
      if (a.length === 1) warnings.push({ nodeId: n.id, field: 'agents', message: 'A team of one: use an AI agent node' })
      break
    }
    case 'whatsapp.buttons': {
      const b = strings(c.buttons)
      if (b.length > 3) err('buttons', 'WhatsApp allows up to 3 buttons')
      if (b.some(x => x.length > 20)) err('buttons', 'A button label is at most 20 characters')
      dupes(b, 'buttons', true)
      if (typeof c.body === 'string' && c.body.length > 1024) err('body', 'The question is at most 1024 characters')
      break
    }
    case 'whatsapp.media': {
      const u = c.url
      if (typeof u === 'string' && u.trim() && !hasTemplate(u) && !/^https:\/\//i.test(u.trim())) err('url', 'Only https links are allowed')
      break
    }
    case 'flow.split': {
      const p = c.percent
      if (p !== undefined && p !== '' && (!Number.isFinite(Number(p)) || Number(p) < 0 || Number(p) > 100)) err('percent', 'Percent must be between 0 and 100')
      break
    }
    case 'flow.wait_until': {
      if (c.mode === 'date') {
        if (empty(c.date)) err('date', 'Date and time is required')
      } else if (typeof c.time === 'string' && c.time.trim() && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(c.time.trim())) err('time', 'Time of day must look like 09:30')
      break
    }
    case 'email.send': {
      const to = c.to
      if (typeof to === 'string' && to.trim() && !hasTemplate(to) && !EMAIL.test(to.trim())) err('to', 'That is not an email address')
      break
    }
    case 'human.approval': {
      const a = c.approvals
      if (a !== undefined && a !== '' && (!Number.isFinite(Number(a)) || Number(a) < 1 || Number(a) > 5)) err('approvals', 'Approvals needed is 1 to 5')
      break
    }
    case 'ai.extract': {
      const f = strings(c.fields)
      if (f.some(x => !VAR_NAME.test(x))) err('fields', 'Field names use letters, numbers and underscores, like order_number')
      if (f.length > 12) err('fields', 'Extract up to 12 fields')
      dupes(f, 'fields')
      break
    }
    case 'data.transform': {
      const v = c.values
      if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).some(k => !VAR_NAME.test(k.trim()))) err('values', 'Names use letters, numbers and underscores')
      break
    }
    case 'data.date': {
      if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
      break
    }
    case 'contact.tag':
      if (strings(c.tags).length > 10) err('tags', 'Up to 10 tags at a time')
      break
    case 'wait.event':
      if (c.event === 'custom' && empty(c.name)) err('name', 'A custom event needs a name')
      else if (typeof c.name === 'string' && c.name.trim() && !hasTemplate(c.name) && !EVENT_NAME.test(c.name.trim())) err('name', EVENT_NAME_HELP)
      break
    case 'wait.any': {
      const e = strings(c.events)
      if (Array.isArray(c.events) && e.length === 0) err('events', 'Pick at least one event')
      if (e.length > 6) err('events', 'Wait for up to 6 events at once')
      if (e.includes('custom') && empty(c.name)) err('name', 'A custom event needs a name')
      else if (typeof c.name === 'string' && c.name.trim() && !hasTemplate(c.name) && !EVENT_NAME.test(c.name.trim())) err('name', EVENT_NAME_HELP)
      if (e.length === 1) warnings.push({ nodeId: n.id, field: 'events', message: 'One event is the same as a Wait for event node' })
      break
    }
    case 'event.emit':
      if (typeof c.name === 'string' && c.name.trim() && !hasTemplate(c.name) && !EVENT_NAME.test(c.name.trim())) err('name', EVENT_NAME_HELP)
      break
    case 'list.filter':
    case 'list.find': {
      const rows = c.conditions
      if (Array.isArray(rows)) {
        if (rows.length === 0) err('conditions', 'Add at least one condition')
        else if (rows.some(r => !r || typeof r !== 'object' || !CONDITION_OPS.some(o => o.value === (r as { op?: unknown }).op))) err('conditions', 'Each condition needs an operator')
        else if (rows.some(r => typeof (r as { field?: unknown }).field !== 'string' || !(r as { field: string }).field.trim())) err('conditions', 'Each condition needs a field')
      }
      break
    }
    case 'flow.for_each_run': {
      const p = c.perMinute
      if (p !== undefined && p !== '' && !hasTemplate(p) && (!Number.isFinite(Number(p)) || Number(p) < 1 || Number(p) > 600)) err('perMinute', 'Runs a minute is 1 to 600')
      if (typeof c.phoneField === 'string' && hasTemplate(c.phoneField)) err('phoneField', 'Give a path into each item, like customer.phone, not a template')
      break
    }
    case 'flow.dedupe':
      if (typeof c.key === 'string' && c.key.length > 200) err('key', 'The key is at most 200 characters')
      break
    case 'flow.business_hours': {
      const t = (v: unknown) => (typeof v === 'string' && TIME.test(v.trim()) ? Number(v.trim().split(':')[0]) * 60 + Number(v.trim().split(':')[1]) : null)
      const start = typeof c.start === 'string' && c.start.trim() ? t(c.start) : 600
      const end = typeof c.end === 'string' && c.end.trim() ? t(c.end) : 1140
      if (start === null) err('start', 'Opening time must look like 09:30')
      if (end === null) err('end', 'Closing time must look like 18:00')
      if (start !== null && end !== null && end <= start) err('end', 'Closing time must be later than the opening time')
      if (Array.isArray(c.days) && strings(c.days).length === 0) err('days', 'Pick at least one day')
      dupes(strings(c.days), 'days')
      break
    }
    case 'data.math': {
      if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
      const x = c.expression
      if (typeof x === 'string' && x.trim() && !hasTemplate(x)) {
        const r = evalMath(x)
        if (!r.ok) err('expression', `That is not a sum: ${r.error.replace(/_/g, ' ')}`)
      }
      if (c.decimals !== undefined && c.decimals !== '' && (!Number.isInteger(Number(c.decimals)) || Number(c.decimals) > 10)) err('decimals', 'Round to a whole number of decimals, up to 10')
      break
    }
    case 'data.random': {
      if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
      if (c.mode === 'integer') {
        const lo = c.min === undefined || c.min === '' ? 1 : Number(c.min)
        const hi = c.max === undefined || c.max === '' ? 100 : Number(c.max)
        if (!Number.isInteger(lo) || !Number.isInteger(hi)) err('min', 'The range uses whole numbers')
        else if (hi < lo) err('max', 'To must not be below From')
      } else {
        if (strings(c.values).length === 0) err('values', 'Add at least one value to pick from')
        if (strings(c.values).length > 50) err('values', 'Up to 50 values')
      }
      break
    }
    case 'data.json': {
      if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
      if (c.mode === 'stringify') {
        if (empty(c.variable)) err('variable', 'Name the run value to turn into JSON')
      } else if (empty(c.source)) err('source', 'The JSON text is required')
      break
    }
    case 'ai.score': {
      const hot = c.hot === undefined || c.hot === '' ? 70 : Number(c.hot)
      const warm = c.warm === undefined || c.warm === '' ? 40 : Number(c.warm)
      if (!Number.isFinite(hot) || hot < 0 || hot > 100) err('hot', 'Hot from is 0 to 100')
      else if (!Number.isFinite(warm) || warm < 0 || warm > 100) err('warm', 'Warm from is 0 to 100')
      else if (warm >= hot) err('warm', 'Warm must start below hot')
      if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
      break
    }
    case 'ai.answer': {
      const m = c.minConfidence
      if (m !== undefined && m !== '' && (!Number.isFinite(Number(m)) || Number(m) < 0 || Number(m) > 100)) err('minConfidence', 'Confidence is 0 to 100')
      break
    }
    case 'store.track_shipment':
    case 'store.product_search': {
      if (typeof c.name === 'string' && c.name.trim() && !VAR_NAME.test(c.name.trim())) err('name', 'Use letters, numbers and underscores')
      const l = c.limit
      if (n.type === 'store.product_search' && l !== undefined && l !== '' && (!Number.isInteger(Number(l)) || Number(l) < 1 || Number(l) > 8)) err('limit', 'Products is 1 to 8')
      break
    }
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
    checkNode(n, errors, warnings)
    checkExtras(n, errors, warnings)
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

  // A trigger flagged needsContact: false can start runs without a contact; nodes that read one would fail them (no_contact).
  if (triggers.length === 1 && nodeSpec(triggers[0].type)?.needsContact === false) {
    for (const n of nodes) {
      const spec = nodeSpec(n.type)
      if (spec && specNeedsContact(spec)) errors.push({ nodeId: n.id, message: `${spec.label} needs a contact, but ${nodeSpec(triggers[0].type)!.label} can start runs without one` })
    }
  }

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
        if (root === 'secrets' && !(n.type === 'http.request' && key === 'headers')) secretHere = true
      }
    }
    for (const id of gone) warnings.push({ nodeId: n.id, message: `{{nodes.${id}}} is not a node in this workflow, so it will be empty` })
    if (secretHere) warnings.push({ nodeId: n.id, message: '{{secrets.*}} works only in HTTP request headers; here it will be empty' })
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
  const free = new Set(nodes.filter(n => nodeSpec(n.type) && !nodeSpec(n.type)!.waits && n.type !== 'flow.loop').map(n => n.id))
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
