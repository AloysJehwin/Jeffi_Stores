import type { WorkflowEventKind, WorkflowNode } from './types'

// Every node type a workflow can use: palette, inspector form, ports and validation read this; the engine maps each
// type to an executor (nodes/index.ts) and a test keeps the two key sets equal. Import-free like tool-manifest.ts.

export const NODE_CATEGORIES = ['trigger', 'message', 'voice', 'wait', 'logic', 'ai', 'showcase', 'contact', 'integration'] as const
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
}

const TRIGGER_EVENTS = [
  { value: 'order.delivered', label: 'Order delivered' },
  { value: 'order.placed_cod', label: 'COD order placed' },
  { value: 'checkout.abandoned', label: 'Checkout abandoned' },
  { value: 'payment.failed', label: 'Payment failed' },
  { value: 'review.missing', label: 'No review after delivery' },
] as const

const WAIT_EVENTS: readonly { value: WorkflowEventKind; label: string }[] = [
  { value: 'whatsapp.reply', label: 'WhatsApp reply' },
  { value: 'call.ended', label: 'Call ended' },
  { value: 'site.ready', label: 'Showcase site ready' },
  { value: 'site.published', label: 'Showcase site published' },
  { value: 'agent.finished', label: 'AI agent finished' },
  { value: 'webhook', label: 'Webhook received' },
]

const LINKS = [
  { value: 'preview', label: 'Preview link' },
  { value: 'live', label: 'Live site link' },
  { value: 'claim', label: 'Claim link' },
] as const

const casePorts = (key: string, extra: string) => (config: Record<string, unknown>) => {
  const cases = Array.isArray(config[key]) ? (config[key] as unknown[]).filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim()) : []
  return [...new Set(cases), extra]
}

export const NODE_MANIFEST: Readonly<Record<string, NodeSpec>> = {
  // Triggers
  'trigger.manual': {
    label: 'Start manually',
    category: 'trigger',
    description: 'Runs for the contacts you add from the workflow page (pick contacts, a list or a CSV).',
    ports: ['out'],
    fields: [],
    trigger: true,
  },
  'trigger.list': {
    label: 'New contact on a list',
    category: 'trigger',
    description: 'Runs once for every contact on the list, and for each new one as the list syncs.',
    ports: ['out'],
    fields: [{ key: 'listId', label: 'List', kind: 'list', required: true }],
    trigger: true,
  },
  'trigger.event': {
    label: 'Store event',
    category: 'trigger',
    description: 'Runs for the shopper when a store event happens (checked every 10 minutes).',
    ports: ['out'],
    fields: [{ key: 'event', label: 'Event', kind: 'select', required: true, options: TRIGGER_EVENTS }],
    trigger: true,
  },
  'trigger.webhook': {
    label: 'Webhook',
    category: 'trigger',
    description: 'Runs when your system (n8n, Zapier, a form) POSTs a phone number to the workflow URL with its secret.',
    ports: ['out'],
    fields: [],
    trigger: true,
  },

  // Messages
  'whatsapp.template': {
    label: 'Send WhatsApp template',
    category: 'message',
    description: 'Sends an approved template. Works outside the 24-hour window; promotional ones need consent.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'template', label: 'Template', kind: 'template', required: true },
      { key: 'variables', label: 'Variables', kind: 'args', help: 'Template variables by name; {{contact.business_name}} and the like work.' },
    ],
    channel: true,
  },
  'whatsapp.text': {
    label: 'Send WhatsApp text',
    category: 'message',
    description: 'Sends free text. Only inside the 24-hour window after the contact last wrote.',
    ports: ['ok', 'error'],
    fields: [{ key: 'text', label: 'Message', kind: 'textarea', required: true }],
    channel: true,
  },
  'sms.template': {
    label: 'Send SMS',
    category: 'message',
    description: 'Sends a DLT-registered SMS template.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'template', label: 'SMS template', kind: 'sms_template', required: true },
      { key: 'variables', label: 'Variables', kind: 'args' },
    ],
    channel: true,
  },
  'link.send': {
    label: 'Send site link',
    category: 'message',
    description: "Sends the contact's Showcase preview, live or claim link on WhatsApp.",
    ports: ['ok', 'error'],
    fields: [{ key: 'link', label: 'Link', kind: 'select', required: true, options: LINKS, default: 'preview' }],
    channel: true,
  },

  // Voice
  'call.place': {
    label: 'Phone call',
    category: 'voice',
    description: 'Calls the contact with an AI agent (inside the calling window, DND and attempt limits apply), then waits for the call to end.',
    ports: ['answered', 'no_answer', 'failed'],
    fields: [
      { key: 'skillId', label: 'Agent', kind: 'skill', required: true },
      { key: 'instruction', label: 'Extra instruction', kind: 'textarea', help: 'Added to the agent for this call only.' },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: "The agent's declared inputs by name; the phone, name and language fill themselves, other inputs fall back to {{trigger.data.<name>}}." },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 60 },
    ],
    waits: true,
    channel: true,
  },

  // Waiting
  'wait.reply': {
    label: 'Wait for WhatsApp reply',
    category: 'wait',
    description: 'Parks the run until the contact replies on WhatsApp, or the time runs out.',
    ports: ['reply', 'timeout'],
    fields: [{ key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 }],
    waits: true,
  },
  'wait.event': {
    label: 'Wait for event',
    category: 'wait',
    description: 'Parks the run until an event for this contact arrives, or the time runs out.',
    ports: ['event', 'timeout'],
    fields: [
      { key: 'event', label: 'Event', kind: 'event', required: true, options: WAIT_EVENTS },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 },
    ],
    waits: true,
  },
  delay: {
    label: 'Delay',
    category: 'wait',
    description: 'Waits a fixed time. With "calling hours only" it lands inside the calling window.',
    ports: ['out'],
    fields: [
      { key: 'minutes', label: 'Minutes', kind: 'minutes', required: true, default: 60 },
      { key: 'callingHoursOnly', label: 'Calling hours only', kind: 'boolean', default: false },
    ],
    waits: true,
  },

  // Logic
  'logic.if': {
    label: 'If',
    category: 'logic',
    description: 'Compares a value from the run and branches.',
    ports: ['true', 'false'],
    fields: [
      { key: 'value', label: 'Value', kind: 'text', required: true, help: 'For example {{nodes.reply.text}} or {{contact.city}}.' },
      {
        key: 'op',
        label: 'Is',
        kind: 'select',
        required: true,
        default: 'equals',
        options: [
          { value: 'equals', label: 'equal to' },
          { value: 'not_equals', label: 'not equal to' },
          { value: 'contains', label: 'containing' },
          { value: 'empty', label: 'empty' },
          { value: 'not_empty', label: 'not empty' },
          { value: 'gt', label: 'greater than' },
          { value: 'lt', label: 'less than' },
        ],
      },
      { key: 'compare', label: 'Compare with', kind: 'text' },
    ],
  },
  'logic.switch': {
    label: 'Switch',
    category: 'logic',
    description: 'Routes by a value: one exit per case, plus "default".',
    ports: casePorts('cases', 'default'),
    fields: [
      { key: 'value', label: 'Value', kind: 'text', required: true },
      { key: 'cases', label: 'Cases', kind: 'labels', required: true },
    ],
  },
  set: {
    label: 'Set values',
    category: 'logic',
    description: 'Stores values on the run as {{vars.<name>}}.',
    ports: ['out'],
    fields: [{ key: 'values', label: 'Values', kind: 'args', required: true }],
  },
  end: {
    label: 'End',
    category: 'logic',
    description: 'Finishes the run with an outcome.',
    ports: [],
    fields: [{ key: 'outcome', label: 'Outcome', kind: 'text', required: true, default: 'done' }],
  },

  // AI (all through the AI gateway)
  'ai.agent': {
    label: 'AI agent',
    category: 'ai',
    description: "Hands the contact to an agent (its skill and tools) until it sets an outcome or hands off. The agent's own skill decides whether it calls or writes on WhatsApp.",
    ports: ['done', 'handed_off', 'failed'],
    fields: [
      { key: 'skillId', label: 'Agent', kind: 'skill', required: true },
      { key: 'instruction', label: 'Goal for this step', kind: 'textarea' },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: "The agent's declared inputs by name; the phone, name and language fill themselves, other inputs fall back to {{trigger.data.<name>}}." },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 4320 },
    ],
    waits: true,
    channel: true,
  },
  'ai.classify': {
    label: 'Classify reply',
    category: 'ai',
    description: 'Sorts a text (usually the last reply) into one of your labels; one exit per label, plus "other".',
    ports: casePorts('labels', 'other'),
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'labels', label: 'Labels', kind: 'labels', required: true, default: ['interested', 'not_interested', 'later'] },
      { key: 'instruction', label: 'How to decide', kind: 'textarea' },
    ],
  },
  'ai.respond': {
    label: 'AI reply',
    category: 'ai',
    description: 'Writes a WhatsApp reply from your instruction and the conversation so far, and sends it.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'instruction', label: 'What to say', kind: 'textarea', required: true },
      { key: 'skillId', label: 'Voice and facts from agent', kind: 'skill' },
    ],
    channel: true,
  },

  // Showcase
  'showcase.build': {
    label: 'Build Showcase site',
    category: 'showcase',
    description: "Starts the contact's Showcase preview from what is known so far, and waits until it is ready.",
    ports: ['ready', 'failed'],
    fields: [
      { key: 'brief', label: 'Extra brief', kind: 'textarea' },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 30 },
    ],
    waits: true,
  },
  'showcase.publish': {
    label: 'Publish Showcase site',
    category: 'showcase',
    description: "Takes the contact's Showcase site live and sends the live and claim links on WhatsApp. If the design is still running it goes live when it ends.",
    ports: ['ok', 'error'],
    fields: [],
    waits: true,
    channel: true,
  },

  // Contact
  'contact.update': {
    label: 'Update contact',
    category: 'contact',
    description: 'Corrects the name, language, category or city, or adds a note.',
    ports: ['ok', 'error'],
    fields: [{ key: 'fields', label: 'Fields', kind: 'args', required: true }],
  },
  'contact.handoff': {
    label: 'Hand to a person',
    category: 'contact',
    description: 'Stops automation for this contact and flags them for your team.',
    ports: ['out'],
    fields: [{ key: 'reason', label: 'Reason', kind: 'text', required: true }],
  },
  'contact.optout': {
    label: 'Opt out',
    category: 'contact',
    description: 'Adds the contact to do-not-contact and ends the run.',
    ports: [],
    fields: [],
  },
  tool: {
    label: 'Run a tool',
    category: 'integration',
    description: 'Runs any outreach tool (order lookup, review link, support ticket…) with the arguments you give.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'tool', label: 'Tool', kind: 'tool', required: true },
      { key: 'args', label: 'Arguments', kind: 'args' },
    ],
  },
  'http.request': {
    label: 'HTTP request',
    category: 'integration',
    description: 'Calls an https URL (n8n, Zapier, your API) with the run as JSON; the JSON answer is kept as this node’s output.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'url', label: 'URL (https)', kind: 'text', required: true },
      { key: 'method', label: 'Method', kind: 'select', default: 'POST', options: [{ value: 'POST', label: 'POST' }, { value: 'GET', label: 'GET' }] },
      { key: 'body', label: 'Extra body fields', kind: 'args' },
    ],
  },
}

export const nodeSpec = (type: string): NodeSpec | null => (Object.prototype.hasOwnProperty.call(NODE_MANIFEST, type) ? NODE_MANIFEST[type] : null)

export const nodePorts = (node: Pick<WorkflowNode, 'type' | 'config'>): string[] => {
  const spec = nodeSpec(node.type)
  if (!spec) return []
  return typeof spec.ports === 'function' ? spec.ports(node.config ?? {}) : [...spec.ports]
}

/** Tools a `tool` node may run: no call-only tools, nothing that needs a live agent run. */
export const WORKFLOW_TOOL_EXCLUDE: readonly string[] = ['endCall', 'switchLanguage', 'scheduleFollowUp', 'scheduleCallback', 'placeCall', 'setOutcome', 'getJob']
