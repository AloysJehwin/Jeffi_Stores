export const NODE_CATEGORIES = ['trigger', 'message', 'voice', 'wait', 'logic', 'flow', 'data', 'ai', 'people', 'store', 'showcase', 'contact', 'integration', 'google', 'tool'] as const
export type NodeCategory = (typeof NODE_CATEGORIES)[number]

export type FieldKind =
  | 'text' // one line, {{templates}} allowed
  | 'phone' // a phone number or {{expression}}; rendered with a phone hint
  | 'textarea' // multi-line, {{templates}} allowed
  | 'number'
  | 'minutes' // a duration in minutes
  | 'boolean'
  | 'select' // one of `options`
  | 'labels' // a list of short strings (switch cases, classify labels)
  | 'skill' // an outreach agent (outreach_skills.id)
  | 'list' // an outreach list (outreach_lists.id)
  | 'template' // an approved WhatsApp template slug
  | 'sms_template' // a DLT SMS template slug
  | 'tool' // a TOOL_MANIFEST name usable outside a call
  | 'args' // key/value pairs, values templated
  | 'event' // a WorkflowEventKind
  | 'agents' // several outreach agents, stored as their slugs (or ids): one exit each on the router
  | 'workflow' // another outreach workflow (workflows.id)
  | 'mapping' // name -> {{template}} or $.json.path pairs
  | 'datetime' // a date and time, or a {{template}} that renders to one
  | 'multiselect' // several of `options`, stored as a list of their values
  | 'conditions' // rows of { field, op, value } on a list item's fields
  | 'inputs' // the trigger's input schema: a WorkflowInput[] (see inputs.ts)
  | 'workflow_inputs' // name -> {{template}} for each input the chosen workflow (config.workflowId) declares
  | 'connection' // a workflow connection (workflow_connections.id)
  | 'workflows' // several outreach workflows (workflows.id[]), e.g. an agent's tools

/** agent: an AI Agent under a call; tool: a tool under an agent; stt / tts: speech engines under a call. */
export type SubNodeKind = 'agent' | 'tool' | 'stt' | 'tts'

export interface FieldSpec {
  key: string
  label: string
  kind: FieldKind
  required?: boolean
  help?: string
  options?: readonly { value: string; label: string }[]
  default?: unknown
  /** Shown only while the sibling field `key` holds one of `in`. */
  showIf?: { key: string; in: unknown[] }
  /** On an `args` field: the editor offers "Fill from inputs" (one row per declared input). */
  fillFromInputs?: boolean
}

export interface NodeSpec {
  label: string
  category: NodeCategory
  description: string
  /** Exits; a function when they come from the node's config (switch cases, classify labels). */
  ports: readonly string[] | ((config: Record<string, unknown>) => string[])
  fields: readonly FieldSpec[]
  /** Starts a workflow; exactly one per graph. */
  trigger?: boolean
  /** Can park the run waiting for an event or a time. */
  waits?: boolean
  /** Touches the contact's phone (call, WhatsApp, SMS): runs under the per-phone lock and the outreach guards. */
  channel?: boolean
  /**
   * Needs a recipient phone; a non-empty `to` satisfies it. A run without a subject and without `to` fails it with no_contact,
   * and publishing refuses it after a trigger that can start such runs. On a trigger, `false` marks one that may start runs
   * without a subject.
   */
  needsContact?: boolean
  /** A sub-node: never a step of the run; it attaches to its parent by an edge of this kind (docs/plans/WORKFLOW_BUILDER_NODES.md). */
  subNode?: SubNodeKind
  /** The sub-node kinds this node takes, with how many (null: any number). */
  slots?: Partial<Record<SubNodeKind, number | null>>
  /** On a tool sub-node: the catalog tool it offers (tool.<name>), or none for tool.http / tool.workflow. */
  builtinTool?: string
  /** What the step puts out, readable later as {{nodes.<id>.<key>}}. */
  outputs?: readonly { key: string; help: string; /** string, number, boolean, object, array or any: the schema view before a run. */ type?: string }[]
}

/** Marks every node of a category as needing the contact. */
export const needContact = (nodes: Record<string, NodeSpec>): Record<string, NodeSpec> => Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, { ...v, needsContact: true }]))

/** A channel node always needs the contact, flagged or not. */
export const specNeedsContact = (spec: Pick<NodeSpec, 'needsContact' | 'channel' | 'trigger'>): boolean => !spec.trigger && (spec.needsContact === true || spec.channel === true)
