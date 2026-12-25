import type { FieldSpec, NodeSpec, OperationSpec, OptionSpec } from './types'

// Service nodes, n8n style: one node per service, a resource and an operation picking what it does, and fields that show
// by them (displayOptions). Pure and browser-safe: the canvas, the inspector, validation and the engine all read these.

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** The value a field holds for visibility: what is set, else the default of the field with that key that shows (operation repeats per resource). */
function valueOf(fields: readonly FieldSpec[], config: Record<string, unknown>, key: string, depth = 0): unknown {
  if (has(config, key) && config[key] !== undefined && config[key] !== '') return config[key]
  const withDefault = fields.filter(f => f.key === key && f.default !== undefined)
  if (withDefault.length < 2 || depth > 4) return withDefault[0]?.default
  return withDefault.find(f => visibleAt(f, config, fields, depth + 1))?.default
}

function visibleAt(f: FieldSpec, config: Record<string, unknown>, fields: readonly FieldSpec[], depth: number): boolean {
  if (f.showIf && !f.showIf.in.includes(valueOf(fields, config, f.showIf.key, depth))) return false
  const d = f.displayOptions
  if (!d) return true
  for (const [k, vals] of Object.entries(d.show ?? {})) if (!vals.includes(valueOf(fields, config, k, depth))) return false
  for (const [k, vals] of Object.entries(d.hide ?? {})) if (vals.includes(valueOf(fields, config, k, depth))) return false
  return true
}

/** True when the field shows for this config: its showIf and its displayOptions both hold. */
export const fieldVisible = (f: FieldSpec, config: Record<string, unknown>, fields: readonly FieldSpec[] = []): boolean => visibleAt(f, config, fields, 0)

/** The fields that show for this config, one per key (the first that shows: n8n repeats `operation` per resource). */
export function visibleFields(spec: Pick<NodeSpec, 'fields'>, config: Record<string, unknown>): FieldSpec[] {
  const seen = new Set<string>()
  const out: FieldSpec[] = []
  for (const f of spec.fields) {
    if (seen.has(f.key) || !fieldVisible(f, config, spec.fields)) continue
    seen.add(f.key)
    out.push(f)
  }
  return out
}

/** The operation this config picks, or undefined on a node without operations. */
export function currentOperation(spec: Pick<NodeSpec, 'operations' | 'fields'>, config: Record<string, unknown>): OperationSpec | undefined {
  if (!spec.operations?.length) return undefined
  const resource = valueOf(spec.fields, config, 'resource')
  const op = valueOf(spec.fields, config, 'operation')
  return spec.operations.find(o => o.value === op && (o.resource === undefined || o.resource === resource))
}

/** The kind a field refers to for installs and requirements: a select that loads the store's WhatsApp templates is a template. */
export const refKind = (f: Pick<FieldSpec, 'kind' | 'loadOptions'>): string => (f.loadOptions === 'wa_templates' ? 'template' : f.kind)

/** Whether the node, as configured, can park the run: the node itself waits, or its operation does. */
export const nodeWaits = (spec: Pick<NodeSpec, 'waits' | 'operations' | 'fields'>, config: Record<string, unknown>): boolean =>
  !!spec.waits || !!currentOperation(spec, config)?.waits

/** The exits for this config: the operation's own, else the node's, plus `error` when "on error: continue" asks for it. */
export function specPorts(spec: Pick<NodeSpec, 'ports' | 'operations' | 'fields'>, config: Record<string, unknown>): string[] {
  const op = currentOperation(spec, config)
  return op?.ports ? [...op.ports] : typeof spec.ports === 'function' ? spec.ports(config) : [...spec.ports]
}

/**
 * Whether a node can hang on a parent's `kind` connector: its own sub-node kind; a usableAsTool node as a tool; the AI Agent (a step
 * with a chat-model slot) as a call's agent. Validation, the compiler and the canvas share this rule.
 */
export function attachableAs(spec: Pick<NodeSpec, 'subNode' | 'slots' | 'usableAsTool' | 'operations' | 'fields' | 'trigger'>, config: Record<string, unknown>, kind: string): boolean {
  if (spec.subNode) return spec.subNode === kind
  if (kind === 'tool') return toolable(spec, config)
  if (kind === 'agent') return spec.slots?.model !== undefined && !spec.trigger
  return false
}

/** Whether this node, as configured, can hang under an agent as a tool. */
export const toolable = (spec: Pick<NodeSpec, 'usableAsTool' | 'operations' | 'fields' | 'trigger' | 'subNode'>, config: Record<string, unknown>): boolean =>
  !!spec.usableAsTool && !spec.trigger && !spec.subNode && !currentOperation(spec, config)?.noTool

/**
 * The resource and operation fields of a service node: one `resource` select (when there are resources) and one `operation`
 * select per resource, each showing only under its resource, as n8n declares them.
 */
export function serviceFields(o: { resources?: readonly OptionSpec[]; operations: readonly OperationSpec[]; defaultResource?: string; defaultOperation?: string }): FieldSpec[] {
  const out: FieldSpec[] = []
  const resources = o.resources ?? []
  if (resources.length) {
    out.push({ key: 'resource', label: 'Resource', kind: 'select', required: true, options: resources.map(r => ({ value: r.value, label: r.label })), default: o.defaultResource ?? resources[0].value })
    for (const r of resources) {
      const ops = o.operations.filter(x => x.resource === r.value)
      if (!ops.length) continue
      out.push({
        key: 'operation',
        label: 'Operation',
        kind: 'select',
        required: true,
        options: ops.map(x => ({ value: x.value, label: x.label })),
        default: (o.defaultResource ?? resources[0].value) === r.value && o.defaultOperation ? o.defaultOperation : ops[0].value,
        displayOptions: { show: { resource: [r.value] } },
      })
    }
  } else {
    out.push({ key: 'operation', label: 'Operation', kind: 'select', required: true, options: o.operations.map(x => ({ value: x.value, label: x.label })), default: o.defaultOperation ?? o.operations[0]?.value })
  }
  return out
}

/** The fields every usableAsTool node carries for when it hangs under an agent (n8n's tool name and description). */
export const TOOL_FIELDS: readonly FieldSpec[] = [
  { key: 'toolName', label: 'Tool name', kind: 'text', toolOnly: true, help: 'What the agent calls it by. Empty: the node name.' },
  { key: 'toolDescription', label: 'Tool description', kind: 'textarea', toolOnly: true, help: 'When the agent should use it and what it does. Empty: the operation’s description.' },
  {
    key: 'runtime',
    label: 'On a live call',
    kind: 'select',
    toolOnly: true,
    default: 'wait',
    options: [
      { value: 'wait', label: 'Wait for the result' },
      { value: 'background', label: 'Run in the background (say a filler line)' },
    ],
  },
  { key: 'filler', label: 'Filler line', kind: 'text', toolOnly: true, help: 'What the agent says while it waits, on calls in the language it is written in.', showIf: { key: 'runtime', in: ['background'] } },
]

/** displayOptions for "only under these operations" (and resource), the common case. */
export const forOps = (operation: readonly string[], resource?: readonly string[]) => ({ show: { operation, ...(resource ? { resource } : {}) } })

/** The label a palette or a step shows: "WhatsApp: Send template". */
export function operationTitle(spec: Pick<NodeSpec, 'label' | 'operations' | 'fields'>, config: Record<string, unknown>): string {
  const op = currentOperation(spec, config)
  return op ? `${spec.label}: ${op.label}` : spec.label
}
