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
  | 'json' // a JSON value, or an expression that gives one
  | 'collection' // optional extras ("Add option"): an object whose keys are `fields`
  | 'fixed_collection' // repeatable rows, each an object of `fields`
  | 'params' // name -> value whose names come from `loadOptions` (a template's {{1}}, {{2}}, header, button)
  | 'output_fields' // a structured output's schema: rows of { name, type, description, values }

/**
 * agent: an AI Agent under a Phone Call; tool: a tool under an agent; stt / tts: speech engines under a call; model, memory, output:
 * an agent's chat model, memory and structured output (n8n's ai_languageModel, ai_memory, ai_outputParser).
 */
export type SubNodeKind = 'agent' | 'tool' | 'stt' | 'tts' | 'model' | 'memory' | 'output'

export interface OptionSpec {
  value: string
  label: string
  description?: string
}

/** One operation of a service node (n8n's `operation`), under a resource when the node has several. */
export interface OperationSpec {
  value: string
  label: string
  description?: string
  /** The resource it belongs to; absent on a node without resources. */
  resource?: string
  /** Its exits; absent: the node's `ports`. */
  ports?: readonly string[]
  /** What it puts out; absent: the node's `outputs`. */
  outputs?: NodeSpec['outputs']
  /** Never offered as an agent tool (a wait, a trigger-only read). */
  noTool?: boolean
  /** Parks the run (send and wait). */
  waits?: boolean
}

/** n8n `displayOptions`: a field shows when every `show` key holds one of its values and no `hide` key does. Keys are field keys, `resource` and `operation` included. */
export interface DisplayOptions {
  show?: Readonly<Record<string, readonly unknown[]>>
  hide?: Readonly<Record<string, readonly unknown[]>>
}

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
  /** Shown only under these conditions (several keys, resource and operation included); with showIf both must hold. */
  displayOptions?: DisplayOptions
  /** Options read from the server (GET …/workflows/options?load=<name>&<dependsOn keys>), read again when a `dependsOn` field changes. */
  loadOptions?: string
  /** The value is the name of a platform secret the workflow needs (a requirement, as a {{secrets.X}} reference is). */
  secretName?: boolean
  dependsOn?: readonly string[]
  /** Under an agent the field can be left to the model (its "Defined by the model" switch writes $fromAI). Default: text-like kinds yes, others no. */
  fromAI?: boolean
  placeholder?: string
  /** The child fields of a collection or fixed_collection. */
  fields?: readonly FieldSpec[]
  /** Shown only while the node hangs under an agent as a tool (tool name, tool description). */
  toolOnly?: boolean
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
  /** A service node (n8n style): its resources and operations; the fields `resource` and `operation` pick one (serviceFields builds them). */
  resources?: readonly OptionSpec[]
  operations?: readonly OperationSpec[]
  /** Can hang under an AI Agent as a tool (edge kind `tool`, from this node to the agent); its fields may then use $fromAI(). */
  usableAsTool?: boolean
  /** What the model is told the tool does when the node's own "Tool description" is empty; the operation's description comes first. */
  toolDescription?: string
  /** The palette's app group and icon (a Tabler icon name). */
  app?: string
  icon?: string
  /** Kept so saved graphs and parked runs still work: hidden from the palette and upgraded to `replacedBy` (migrate/). */
  deprecated?: { replacedBy: string }
}

/** Marks every node of a category as needing the contact. */
export const needContact = (nodes: Record<string, NodeSpec>): Record<string, NodeSpec> => Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, { ...v, needsContact: true }]))

/** A channel node always needs the contact, flagged or not. */
export const specNeedsContact = (spec: Pick<NodeSpec, 'needsContact' | 'channel' | 'trigger'>): boolean => !spec.trigger && (spec.needsContact === true || spec.channel === true)
