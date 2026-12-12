// n8n workflow JSON <-> our items graph. Built on n8n's public export format; nodes map through `n8nType` on the specs.
// Pure: no DB, no secrets. Anything with no equivalent becomes a placeholder and a warning.

import { randomUUID } from 'node:crypto'
import { nodePorts, nodeSpec, NODE_MANIFEST } from '../node-manifest'
import type { StickyNote } from '../portable'
import type { NodeOnError, NodeSettings, WorkflowEdge, WorkflowGraph, WorkflowNode } from '../types'
import type { ExportN8nResponse, ImportN8nResponse } from './api-types'

export class N8nImportError extends Error {
  readonly status = 400
  constructor(message: string) {
    super(message)
    this.name = 'N8nImportError'
  }
}

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

const STICKY = 'n8n-nodes-base.stickyNote'
const NOOP = 'n8n-nodes-base.noOp'
const PLACEHOLDER_NOTE = 'Jeffi node '
const MAX_NODES = 500

const N8N_TO_TYPE: Record<string, string> = Object.fromEntries(Object.entries(NODE_MANIFEST).filter(([, s]) => s.n8nType).map(([k, s]) => [s.n8nType as string, k]))

/** The node version we export, and the oldest we read without warning (older versions keep parameters in another shape). */
const EXPORT_VERSION: Record<string, number> = {
  'n8n-nodes-base.set': 3.4, 'n8n-nodes-base.if': 2.2, 'n8n-nodes-base.filter': 2.2, 'n8n-nodes-base.switch': 3.2, 'n8n-nodes-base.merge': 3,
  'n8n-nodes-base.splitInBatches': 3, 'n8n-nodes-base.code': 2, 'n8n-nodes-base.httpRequest': 4.2, 'n8n-nodes-base.webhook': 2,
  'n8n-nodes-base.scheduleTrigger': 1.2, 'n8n-nodes-base.wait': 1.1, 'n8n-nodes-base.executeWorkflow': 1.1, 'n8n-nodes-base.formTrigger': 2.2,
}
const MIN_VERSION: Record<string, number> = { 'n8n-nodes-base.set': 3, 'n8n-nodes-base.if': 2, 'n8n-nodes-base.filter': 2, 'n8n-nodes-base.switch': 3, 'n8n-nodes-base.merge': 3 }

const STICKY_COLORS = ['yellow', 'blue', 'green', 'pink', 'gray']

const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '')
/** The editor's node id scheme (components/.../graph-utils newNodeId): the type, then _2, _3 when taken. */
function freshId(base: string, taken: Set<string>): string {
  const b = slug(base) || 'node'
  for (let i = 1; ; i++) {
    const id = i === 1 ? b : `${b}_${i}`
    if (!taken.has(id)) {
      taken.add(id)
      return id
    }
  }
}

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T))
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

/** The input slot ids of a node (Merge: input1..N); [] for single-input nodes. */
function inputSlots(type: string, config: Json): string[] {
  const inp = nodeSpec(type)?.inputs
  const list = typeof inp === 'function' ? inp(config) : inp
  return list && list.length > 1 ? [...list] : []
}

// ---- import ----

/** Finds { nodes, connections } in a file, a { workflow } wrapper or a bare paste. */
function locate(json: unknown): Json {
  let v = json
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      throw new N8nImportError('The text is not valid JSON')
    }
  }
  if (Array.isArray(v) && v.length === 1) v = v[0]
  if (isObj(v) && isObj(v.workflow) && !Array.isArray(v.nodes)) v = v.workflow
  if (!isObj(v)) throw new N8nImportError('Expected an n8n workflow: a JSON object with "nodes" and "connections"')
  if (!Array.isArray(v.nodes)) throw new N8nImportError('The workflow has no "nodes" list')
  if (v.connections !== undefined && !isObj(v.connections)) throw new N8nImportError('"connections" must be an object')
  if (v.nodes.length > MAX_NODES) throw new N8nImportError(`The workflow has more than ${MAX_NODES} nodes`)
  return v
}

/** n8n resource locators ({ __rl, value }) hold a plain value here. */
const unwrapRl = (v: unknown): unknown => (isObj(v) && v.__rl === true ? v.value : v)

function importParams(type: string, n8nType: string, name: string, params: Json, warnings: string[]): Json {
  const spec = nodeSpec(type)
  const out: Json = {}
  const dropped: string[] = []
  const known = new Set((spec?.fields ?? []).map(f => f.key))
  for (const [k, v] of Object.entries(params)) {
    if (known.has(k)) out[k] = unwrapRl(clone(v))
    else dropped.push(k)
  }
  if (dropped.length) warnings.push(`"${name}": parameters with no equivalent were dropped (${dropped.join(', ')})`)
  if (n8nType === 'n8n-nodes-base.httpRequest') {
    const auth = params.authentication
    if (auth === 'genericCredentialType' || auth === 'predefinedCredentialType') {
      out.authentication = 'none'
      warnings.push(`"${name}": authentication was not imported; set up a connection and choose it in the node`)
    }
  }
  if (n8nType === 'n8n-nodes-base.webhook' && out.authentication && out.authentication !== 'none') {
    warnings.push(`"${name}": webhook authentication needs a connection; set one up and choose it in the node`)
  }
  if (n8nType === 'n8n-nodes-base.executeWorkflow' && out.workflowId !== undefined) {
    warnings.push(`"${name}": the workflow to run is chosen by id in this install; pick it again`)
    out.workflowId = ''
  }
  if (n8nType === 'n8n-nodes-base.code' && typeof params.language === 'string' && params.language.toLowerCase().startsWith('python')) {
    warnings.push(`"${name}": Python code is kept but only JavaScript runs reliably here`)
  }
  if (n8nType === 'n8n-nodes-base.merge') {
    // n8n v2 modes.
    const legacy: Record<string, Json> = {
      mergeByIndex: { mode: 'combine', combineBy: 'combineByPosition' },
      mergeByPosition: { mode: 'combine', combineBy: 'combineByPosition' },
      mergeByKey: { mode: 'combine', combineBy: 'combineByFields' },
      multiplex: { mode: 'combine', combineBy: 'combineAll' },
      passThrough: { mode: 'chooseBranch' },
      wait: { mode: 'append' },
    }
    const m = typeof params.mode === 'string' ? legacy[params.mode] : undefined
    if (m) {
      Object.assign(out, m)
      warnings.push(`"${name}": older Merge mode "${String(params.mode)}" was converted; check its options`)
    }
  }
  if (n8nType === 'n8n-nodes-base.if' || n8nType === 'n8n-nodes-base.filter') {
    const c = out.conditions
    if (isObj(c) && !Array.isArray(c.conditions)) warnings.push(`"${name}": its conditions use an older format and were not converted; rebuild them`)
  }
  return out
}

function importSettings(n: Json): { settings?: NodeSettings; disabled?: boolean } {
  const s: NodeSettings = {}
  if (n.retryOnFail === true) {
    const tries = Math.min(10, Math.floor(num(n.maxTries, 3)))
    if (tries >= 2) s.retry = { maxAttempts: tries, delaySeconds: Math.max(1, Math.min(86400, Math.round(num(n.waitBetweenTries, 1000) / 1000))), backoff: 'fixed' }
  }
  const onError = n.onError
  if (onError === 'continueErrorOutput') s.onError = 'errorOutput'
  else if (onError === 'continueRegularOutput') s.onError = 'continue'
  else if (onError === 'stopWorkflow') s.onError = 'stop'
  else if (n.continueOnFail === true) s.onError = 'continue'
  if (n.alwaysOutputData === true) s.alwaysOutputData = true
  if (n.executeOnce === true) s.executeOnce = true
  if (typeof n.notes === 'string' && n.notes.trim()) s.notes = n.notes
  return { settings: Object.keys(s).length ? s : undefined, disabled: n.disabled === true ? true : undefined }
}

export function importN8n(json: unknown): ImportN8nResponse {
  const wf = locate(json)
  const warnings: string[] = []
  const rawNodes = wf.nodes as unknown[]

  const wfSettings = isObj(wf.settings) ? wf.settings : {}
  if (wfSettings.executionOrder !== 'v1') warnings.push('The workflow does not use n8n\'s "v1" execution order; the order of branches may differ from what you saw in n8n')
  if (typeof wfSettings.timezone === 'string' && wfSettings.timezone) warnings.push(`The workflow time zone (${wfSettings.timezone}) was not imported; set it in the workflow settings`)

  const taken = new Set<string>()
  const names = new Set<string>()
  const nodes: WorkflowNode[] = []
  const notes: StickyNote[] = []
  const idByName = new Map<string, string>()
  const origByName = new Map<string, string>()

  const uniqueName = (raw: string): string => {
    let name = raw || 'Node'
    for (let i = 2; names.has(name); i++) name = `${raw || 'Node'} ${i}`
    if (name !== raw) warnings.push(`Two nodes were named "${raw}"; the second is now "${name}"`)
    names.add(name)
    return name
  }

  for (const raw of rawNodes) {
    if (!isObj(raw)) continue
    const n8nType = typeof raw.type === 'string' ? raw.type : ''
    const rawName = typeof raw.name === 'string' ? raw.name : ''
    const pos = Array.isArray(raw.position) ? raw.position : []
    const position = { x: num(pos[0], 0), y: num(pos[1], 0) }
    const params = isObj(raw.parameters) ? raw.parameters : {}
    if (!n8nType) {
      warnings.push(`A node without a type${rawName ? ` ("${rawName}")` : ''} was skipped`)
      continue
    }

    if (n8nType === STICKY) {
      const colorIdx = Math.max(1, Math.floor(num(params.color, 1))) - 1
      notes.push({
        id: freshId('note', taken),
        text: typeof params.content === 'string' ? params.content : '',
        color: STICKY_COLORS[colorIdx % STICKY_COLORS.length],
        position,
        size: { width: Math.max(40, num(params.width, 240)), height: Math.max(40, num(params.height, 160)) },
      })
      continue
    }

    const name = uniqueName(rawName || n8nType.split('.').pop() || 'Node')
    let type = N8N_TO_TYPE[n8nType]
    let config: Json = {}
    let placeholder = false

    // A Jeffi-only node exported by us as a No Operation carries its type and config in the note.
    const noteText = typeof raw.notes === 'string' ? raw.notes : ''
    if (n8nType === NOOP && noteText.startsWith(PLACEHOLDER_NOTE)) {
      const nl = noteText.indexOf('\n')
      const t = noteText.slice(PLACEHOLDER_NOTE.length, nl < 0 ? undefined : nl).trim()
      if (t && nodeSpec(t)) {
        try {
          const c = JSON.parse(nl < 0 ? '{}' : noteText.slice(nl + 1))
          if (isObj(c)) {
            type = t
            config = c
            placeholder = true
          }
        } catch {
          /* falls through to a plain No Operation */
        }
      }
    }

    if (!type) {
      type = 'core.noOp'
      placeholder = true
      warnings.push(`"${name}" is an n8n node (${n8nType}) with no equivalent here; it became a No Operation placeholder and its connections were kept`)
    } else if (!placeholder) {
      config = importParams(type, n8nType, name, params, warnings)
      const ver = num(raw.typeVersion, 1)
      const min = MIN_VERSION[n8nType]
      if (min && ver < min) warnings.push(`"${name}" is an older version (${ver}) of ${n8nType.split('.').pop()}; check its parameters`)
    }

    const creds = isObj(raw.credentials) ? Object.keys(raw.credentials) : []
    if (creds.length) warnings.push(`"${name}" used credentials (${creds.join(', ')}); they are never imported, so set up a connection for it`)

    const { settings, disabled } = importSettings(raw)
    const id = freshId(type, taken)
    const node: WorkflowNode = { id, type, label: name, config, position }
    if (settings) {
      // Our own marker note is not a user note.
      if (settings.notes?.startsWith(PLACEHOLDER_NOTE)) delete settings.notes
      if (Object.keys(settings).length) node.settings = settings
    }
    if (disabled) node.disabled = true
    nodes.push(node)
    idByName.set(name, id)
    origByName.set(rawName, name)
  }

  const byId = new Map(nodes.map(n => [n.id, n]))
  const edges: WorkflowEdge[] = []
  const edgeIds = new Set<string>()
  const conns = isObj(wf.connections) ? wf.connections : {}
  for (const [srcName, byType] of Object.entries(conns)) {
    const srcId = idByName.get(origByName.get(srcName) ?? srcName)
    if (!srcId) continue
    const src = byId.get(srcId) as WorkflowNode
    if (!isObj(byType)) continue
    const ports = nodePorts(src)
    for (const [ctype, outputs] of Object.entries(byType)) {
      if (ctype !== 'main') {
        warnings.push(`"${src.label}": connections of type "${ctype}" (AI sub-nodes) are not supported and were dropped`)
        continue
      }
      if (!Array.isArray(outputs)) continue
      outputs.forEach((targets, outIdx) => {
        if (!Array.isArray(targets)) return
        for (const t of targets) {
          if (!isObj(t) || typeof t.node !== 'string') continue
          const dstId = idByName.get(origByName.get(t.node) ?? t.node)
          const dst = dstId ? byId.get(dstId) : undefined
          if (!dst) continue
          const fromPort = ports[outIdx]
          if (!fromPort) {
            warnings.push(`"${src.label}" has a connection from output ${outIdx + 1} but this node has only ${ports.length || 0}; it was dropped`)
            continue
          }
          const edge: WorkflowEdge = { id: '', from: src.id, fromPort, to: dst.id }
          const slots = inputSlots(dst.type, dst.config)
          if (slots.length) edge.toPort = slots[Math.min(Math.max(0, Math.floor(num(t.index, 0))), slots.length - 1)]
          let id = `e_${src.id}_${fromPort}_${dst.id}${edge.toPort ? `_${edge.toPort}` : ''}`
          while (edgeIds.has(id)) id += '_x'
          edgeIds.add(id)
          edge.id = id
          edges.push(edge)
        }
      })
    }
  }

  const graph: WorkflowGraph = { engine: 'items', nodes, edges }
  if (notes.length) graph.notes = notes

  if (isObj(wf.pinData)) {
    const pin: NonNullable<WorkflowGraph['pinData']> = {}
    for (const [name, items] of Object.entries(wf.pinData)) {
      const id = idByName.get(origByName.get(name) ?? name)
      if (!id || !Array.isArray(items)) continue
      pin[id] = items.filter(isObj).map(it => {
        if (isObj(it.json)) return { json: clone(it.json), ...(isObj(it.binary) ? { binary: clone(it.binary) } : {}) }
        return { json: clone(it) }
      })
    }
    if (Object.keys(pin).length) graph.pinData = pin
  }

  return { graph, warnings }
}

// ---- export ----

const ON_ERROR_OUT: Record<NodeOnError, string> = { stop: 'stopWorkflow', continue: 'continueRegularOutput', errorOutput: 'continueErrorOutput' }

export function exportN8n(graph: WorkflowGraph, meta: { name: string }): ExportN8nResponse {
  const warnings: string[] = []
  const nameById = new Map<string, string>()
  const names = new Set<string>()
  for (const n of graph.nodes) {
    const base = n.label?.trim() || nodeSpec(n.type)?.label || n.type
    let name = base
    for (let i = 2; names.has(name); i++) name = `${base} ${i}`
    names.add(name)
    nameById.set(n.id, name)
  }

  const nodes: Json[] = []
  for (const n of graph.nodes) {
    const spec = nodeSpec(n.type)
    const name = nameById.get(n.id) as string
    let type = spec?.n8nType
    let parameters: Json = clone(n.config ?? {})
    const extra: Json = {}
    if (!type) {
      type = NOOP
      parameters = {}
      extra.notes = `${PLACEHOLDER_NOTE}${n.type}\n${JSON.stringify(n.config ?? {})}`
      warnings.push(`"${name}" (${n.type}) has no n8n equivalent; it was exported as a No Operation that keeps its settings in the note`)
      if (nodePorts(n).length > 1) warnings.push(`"${name}" has several outputs; n8n's No Operation has one, so its extra connections will not run there`)
    } else {
      if (type === 'n8n-nodes-base.httpRequest' && parameters.authentication === 'connection') {
        parameters.authentication = 'none'
        delete parameters.connectionId
        warnings.push(`"${name}": its connection was not exported; set up credentials in n8n`)
      }
      if (type === 'n8n-nodes-base.webhook' && parameters.connectionId !== undefined) {
        delete parameters.connectionId
        if (parameters.authentication && parameters.authentication !== 'none') warnings.push(`"${name}": webhook authentication needs credentials set up in n8n`)
      }
      if (type === 'n8n-nodes-base.executeWorkflow' && parameters.workflowId) {
        warnings.push(`"${name}": the workflow id belongs to this install; pick the workflow again in n8n`)
        parameters.workflowId = { __rl: true, value: '', mode: 'id' }
      }
    }
    const s = n.settings
    if (s?.retry) {
      extra.retryOnFail = true
      extra.maxTries = Math.min(5, s.retry.maxAttempts)
      extra.waitBetweenTries = Math.min(5000, s.retry.delaySeconds * 1000)
      if (s.retry.maxAttempts > 5 || s.retry.delaySeconds > 5 || s.retry.backoff === 'exponential') warnings.push(`"${name}": n8n retries at most 5 times, 5 seconds apart, with no backoff; the retry settings were trimmed`)
    }
    if (s?.timeoutSeconds) warnings.push(`"${name}": the node timeout has no n8n equivalent and was dropped`)
    if (s?.onError) extra.onError = ON_ERROR_OUT[s.onError]
    if (s?.alwaysOutputData) extra.alwaysOutputData = true
    if (s?.executeOnce) extra.executeOnce = true
    if (s?.notes && extra.notes === undefined) {
      extra.notes = s.notes
      extra.notesInFlow = true
    }
    if (n.disabled) extra.disabled = true
    nodes.push({
      parameters,
      id: randomUUID(),
      name,
      type,
      typeVersion: EXPORT_VERSION[type] ?? 1,
      position: [Math.round(n.position?.x ?? 0), Math.round(n.position?.y ?? 0)],
      ...extra,
    })
  }

  for (const note of graph.notes ?? []) {
    let name = 'Sticky Note'
    for (let i = 2; names.has(name); i++) name = `Sticky Note ${i}`
    names.add(name)
    const color = STICKY_COLORS.indexOf(note.color ?? 'yellow')
    nodes.push({
      parameters: { content: note.text, height: note.size?.height ?? 160, width: note.size?.width ?? 240, color: color < 0 ? 1 : color + 1 },
      id: randomUUID(),
      name,
      type: STICKY,
      typeVersion: 1,
      position: [Math.round(note.position.x), Math.round(note.position.y)],
    })
  }
  if (graph.groups?.length) warnings.push('Node groups (builders) are layout only and were not exported')

  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const connections: Record<string, { main: ({ node: string; type: 'main'; index: number }[] | null)[] }> = {}
  for (const e of graph.edges) {
    if (e.kind && e.kind !== 'main') {
      warnings.push(`A "${e.kind}" sub-node connection (${nameById.get(e.from) ?? e.from}) is not supported by this export and was dropped`)
      continue
    }
    const src = byId.get(e.from)
    const dst = byId.get(e.to)
    if (!src || !dst) continue
    const outIdx = nodePorts(src).indexOf(e.fromPort)
    if (outIdx < 0) {
      warnings.push(`"${nameById.get(src.id)}" has a connection from the unknown output "${e.fromPort}"; it was dropped`)
      continue
    }
    const slots = inputSlots(dst.type, dst.config)
    const index = e.toPort && slots.length ? Math.max(0, slots.indexOf(e.toPort)) : 0
    const srcName = nameById.get(src.id) as string
    const main = (connections[srcName] ??= { main: [] }).main
    while (main.length <= outIdx) main.push(null)
    const list = main[outIdx] ?? (main[outIdx] = [])
    list.push({ node: nameById.get(dst.id) as string, type: 'main', index })
  }
  // n8n writes [] for an output with no targets.
  for (const c of Object.values(connections)) c.main = c.main.map(m => m ?? [])

  const pinData: Record<string, unknown[]> = {}
  for (const [id, items] of Object.entries(graph.pinData ?? {})) {
    const name = nameById.get(id)
    if (name) pinData[name] = clone(items)
  }

  const json: Json = {
    name: meta.name,
    nodes,
    connections,
    pinData,
    active: false,
    settings: { executionOrder: 'v1' },
    tags: [],
  }
  return { json, warnings }
}
