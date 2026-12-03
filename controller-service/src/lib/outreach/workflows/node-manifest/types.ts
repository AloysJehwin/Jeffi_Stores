export const NODE_CATEGORIES = ['trigger', 'message', 'voice', 'wait', 'logic', 'flow', 'data', 'ai', 'people', 'store', 'showcase', 'contact', 'integration'] as const
export type NodeCategory = (typeof NODE_CATEGORIES)[number]

export type FieldKind =
  | 'text' // one line, {{templates}} allowed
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

export interface FieldSpec {
  key: string
  label: string
  kind: FieldKind
  required?: boolean
  help?: string
  options?: readonly { value: string; label: string }[]
  default?: unknown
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
  /** What the step puts out, readable later as {{nodes.<id>.<key>}}. */
  outputs?: readonly { key: string; help: string }[]
}
