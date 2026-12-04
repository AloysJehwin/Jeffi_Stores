import type { WorkflowEventKind, WorkflowNode } from './types'

// Every node type a workflow can use: palette, inspector form, ports and validation read this; the engine maps each
// type to an executor (nodes/index.ts) and a test keeps the two key sets equal. Import-free like tool-manifest.ts.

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

/** Store events for a shopper workflow. */
export const STORE_TRIGGER_EVENTS = [
  { value: 'order.delivered', label: 'Order delivered' },
  { value: 'order.placed_cod', label: 'COD order placed' },
  { value: 'checkout.abandoned', label: 'Checkout abandoned' },
  { value: 'payment.failed', label: 'Payment failed' },
  { value: 'review.missing', label: 'No review after delivery' },
] as const

/** Platform events for a store-owner workflow (lib/outreach/owners/triggers.ts). `days` is the lead time or the wait each uses. */
export const OWNER_TRIGGER_EVENTS = [
  { value: 'trial.ending', label: 'Trial ending soon', days: 3, daysHelp: 'Starts when the trial ends within this many days' },
  { value: 'wallet.low', label: 'Wallet balance low', days: null, daysHelp: null },
  { value: 'kyb.pending', label: 'Verification pending', days: 2, daysHelp: 'Starts when it has been pending this many days' },
  { value: 'kyb.rejected', label: 'Verification rejected', days: null, daysHelp: null },
  { value: 'setup.stalled', label: 'Setup stalled', days: 3, daysHelp: 'Starts when setup is unfinished this many days after the store went live' },
  { value: 'store.inactive', label: 'Store inactive', days: 30, daysHelp: 'Starts when there has been no order for this many days' },
  { value: 'whatsapp.unlinked', label: 'WhatsApp not linked', days: 3, daysHelp: 'Starts when no WhatsApp number is linked this many days after the store went live' },
] as const
export type OwnerTriggerEvent = (typeof OWNER_TRIGGER_EVENTS)[number]['value']
export const isOwnerEvent = (v: unknown): v is OwnerTriggerEvent => OWNER_TRIGGER_EVENTS.some(e => e.value === v)

// One select for both audiences; the editor shows the subset that fits the workflow's audience (ownerEventOptions).
const TRIGGER_EVENTS = [...STORE_TRIGGER_EVENTS, ...OWNER_TRIGGER_EVENTS.map(({ value, label }) => ({ value, label }))] as const

const WAIT_EVENTS: readonly { value: WorkflowEventKind; label: string }[] = [
  { value: 'whatsapp.reply', label: 'WhatsApp reply' },
  { value: 'call.ended', label: 'Call ended' },
  { value: 'site.ready', label: 'Showcase site ready' },
  { value: 'site.published', label: 'Showcase site published' },
  { value: 'agent.finished', label: 'AI agent finished' },
  { value: 'webhook', label: 'Webhook received' },
  { value: 'workflow.finished', label: 'Another workflow finished' },
  { value: 'approval.decided', label: 'Approval decided' },
  { value: 'custom', label: 'Custom event (by name)' },
]

// What wait.any can listen for: no approval or sub-workflow results, which belong to their own nodes.
const ANY_EVENTS = WAIT_EVENTS.filter(e => e.value !== 'approval.decided' && e.value !== 'workflow.finished')

const DAYS = [
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' },
] as const

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
] as const

const saveAs = (help: string): FieldSpec => ({ key: 'name', label: 'Save as', kind: 'text', help })

const anyPorts = (config: Record<string, unknown>): string[] => {
  const allowed = new Set(ANY_EVENTS.map(e => e.value as string))
  const picked = Array.isArray(config.events) ? (config.events as unknown[]).filter((v): v is string => typeof v === 'string' && allowed.has(v)) : []
  return [...new Set([...picked, 'timeout'])]
}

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
    description: 'Runs when an event happens: for a shopper a store event, for a store owner a platform event such as a trial ending or a low wallet (checked every 10 minutes).',
    ports: ['out'],
    fields: [
      { key: 'event', label: 'Event', kind: 'select', required: true, options: TRIGGER_EVENTS },
      { key: 'days', label: 'Days', kind: 'number', help: 'Store owner events only: how many days ahead or how long the condition lasts first; the default is shown when you pick the event.' },
    ],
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
    outputs: [
      { key: 'callId', help: 'The call; after a switch of language, the ring-back.' },
      { key: 'answered', help: 'True when the contact picked up.' },
      { key: 'status', help: 'completed, no_answer, busy, voicemail or failed.' },
      { key: 'outcome', help: 'What the agent recorded (interested, callback and so on).' },
      { key: 'duration', help: 'Seconds connected.' },
      { key: 'transcript', help: 'Turns as {role: agent|caller, text, offsetS, interrupted}; phone numbers masked.' },
      { key: 'transcriptText', help: 'The same turns as "Agent: …" and "Caller: …" lines.' },
      { key: 'transcriptTruncated', help: 'True when only the latest turns of a long call are kept.' },
      { key: 'summary', help: 'The call summary, when there is one.' },
      { key: 'hangupBy', help: 'caller, agent, system or operator.' },
      { key: 'endReason', help: 'Why the call ended.' },
      { key: 'error', help: 'The error of a failed call.' },
      { key: 'hasRecording', help: 'True when a recording was stored.' },
    ],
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
      { key: 'name', label: 'Custom event name', kind: 'text', help: 'Only for a custom event: it must match the name an Emit event node uses.' },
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

  // Flow
  'flow.subworkflow': {
    label: 'Run workflow',
    category: 'flow',
    description: 'Starts another active workflow for this contact and, if you choose, waits until that run finishes.',
    ports: ['completed', 'failed'],
    fields: [
      { key: 'workflowId', label: 'Workflow', kind: 'workflow', required: true, help: 'It must be published and active, and for the same kind of contact.' },
      { key: 'wait', label: 'Wait until it finishes', kind: 'boolean', default: true },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 1440 },
    ],
    waits: true,
  },
  'flow.split': {
    label: 'Split A/B',
    category: 'flow',
    description: 'Sends a share of contacts out of "a" and the rest out of "b". The same contact always takes the same side.',
    ports: ['a', 'b'],
    fields: [
      { key: 'percent', label: 'Percent to "a"', kind: 'number', required: true, default: 50, help: '0 to 100.' },
      { key: 'salt', label: 'Test name', kind: 'text', help: 'Contacts split differently under another name. Leave empty to use this node.' },
    ],
  },
  'flow.wait_until': {
    label: 'Wait until',
    category: 'flow',
    description: 'Holds the run until a time of day (India time) or a date.',
    ports: ['out'],
    fields: [
      {
        key: 'mode',
        label: 'Wait for',
        kind: 'select',
        required: true,
        default: 'time_of_day',
        options: [
          { value: 'time_of_day', label: 'the next time of day (IST)' },
          { value: 'date', label: 'a date and time' },
        ],
      },
      { key: 'time', label: 'Time of day (IST)', kind: 'text', default: '10:00', help: '24-hour HH:MM, like 09:30. Used for "time of day".' },
      { key: 'date', label: 'Date and time', kind: 'datetime', help: 'Used for "a date and time"; {{vars.when}} works too.' },
    ],
    waits: true,
  },
  'flow.stop': {
    label: 'Stop with error',
    category: 'flow',
    description: 'Ends the run as failed with a reason you can read in the run view.',
    ports: [],
    fields: [{ key: 'reason', label: 'Reason', kind: 'text', required: true, default: 'Stopped by the workflow' }],
  },
  'flow.loop': {
    label: 'For each',
    category: 'flow',
    description: 'Runs the steps after "item" once for each entry of a list, then goes on from "done". Connect the last step back into this node.',
    ports: ['item', 'done'],
    fields: [
      { key: 'items', label: 'List', kind: 'text', required: true, help: 'A JSON array like {{trigger.data.items}}, or values separated by commas. Each turn sees {{vars.item}} and {{vars.index}}.' },
      { key: 'max', label: 'At most', kind: 'number', default: 20, help: '1 to 50 entries. A run takes at most 200 steps in all.' },
    ],
  },

  // Data
  'data.lookup': {
    label: 'Look up record',
    category: 'data',
    description: 'Reads the contact, a store customer, an order or a product. Orders must belong to the contact.',
    ports: ['found', 'not_found'],
    fields: [
      {
        key: 'kind',
        label: 'Look up',
        kind: 'select',
        required: true,
        default: 'contact',
        options: [
          { value: 'contact', label: 'Contact' },
          { value: 'customer', label: 'Store customer' },
          { value: 'order', label: 'Order' },
          { value: 'product', label: 'Product' },
        ],
      },
      { key: 'ref', label: 'Id, number or phone', kind: 'text', help: 'Empty looks up the contact (or the customer on the contact’s phone). An order takes its number; a product its id or slug.' },
    ],
  },
  'data.transform': {
    label: 'Transform data',
    category: 'data',
    description: 'Sets several run values from templates, or from a JSON answer with paths like $.items.0.name.',
    ports: ['out'],
    fields: [
      { key: 'source', label: 'JSON source', kind: 'text', help: 'For example {{nodes.call_api.body}}. Needed only for $.paths.' },
      { key: 'values', label: 'Values', kind: 'mapping', required: true, help: 'Name on the left; on the right a {{template}} or a $.path into the source. They become {{vars.<name>}}.' },
    ],
  },
  'data.date': {
    label: 'Date and time',
    category: 'data',
    description: 'Adds or subtracts a time from a date, or formats it.',
    ports: ['out', 'error'],
    fields: [
      { key: 'base', label: 'Date', kind: 'datetime', help: 'Empty means now.' },
      {
        key: 'op',
        label: 'Do',
        kind: 'select',
        required: true,
        default: 'add',
        options: [
          { value: 'add', label: 'Add' },
          { value: 'subtract', label: 'Subtract' },
          { value: 'format', label: 'Only format' },
        ],
      },
      { key: 'amount', label: 'Amount', kind: 'number', default: 1 },
      {
        key: 'unit',
        label: 'Unit',
        kind: 'select',
        default: 'days',
        options: [
          { value: 'minutes', label: 'minutes' },
          { value: 'hours', label: 'hours' },
          { value: 'days', label: 'days' },
        ],
      },
      {
        key: 'format',
        label: 'Format',
        kind: 'select',
        default: 'iso',
        options: [
          { value: 'iso', label: 'ISO (2026-12-02T10:00:00Z)' },
          { value: 'date_ist', label: 'Date, IST (2 Dec 2026)' },
          { value: 'datetime_ist', label: 'Date and time, IST' },
          { value: 'time_ist', label: 'Time, IST' },
          { value: 'epoch', label: 'Unix seconds' },
        ],
      },
      { key: 'name', label: 'Save as', kind: 'text', help: 'A name to keep the result under as {{vars.<name>}}.' },
    ],
  },
  'list.add': {
    label: 'Move to list',
    category: 'data',
    description: 'Puts the contact on another outreach list (a contact is on one list, so this moves it). The list must be in the same program.',
    ports: ['ok', 'error'],
    fields: [{ key: 'listId', label: 'List', kind: 'list', required: true }],
  },
  'contact.tag': {
    label: 'Tag contact',
    category: 'contact',
    description: 'Adds or removes tags on the contact’s record.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'tags', label: 'Tags', kind: 'labels', required: true },
      {
        key: 'mode',
        label: 'Do',
        kind: 'select',
        default: 'add',
        options: [
          { value: 'add', label: 'Add the tags' },
          { value: 'remove', label: 'Remove the tags' },
        ],
      },
    ],
  },
  'contact.note': {
    label: 'Add note',
    category: 'contact',
    description: 'Keeps a short note on the contact’s record for your team.',
    ports: ['ok', 'error'],
    fields: [{ key: 'text', label: 'Note', kind: 'textarea', required: true }],
  },

  // Agents working together
  'agent.router': {
    label: 'Route to agent',
    category: 'ai',
    description: 'A supervisor: reads a text and picks the agent whose title and description fit it best. One exit per agent, plus "none".',
    ports: casePorts('agents', 'none'),
    fields: [
      { key: 'agents', label: 'Agents to choose from', kind: 'agents', required: true },
      { key: 'text', label: 'Text to route', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'instruction', label: 'How to decide', kind: 'textarea', help: 'Optional: rules for the supervisor, like "refund requests always go to billing".' },
    ],
  },
  'agent.team': {
    label: 'Agent team',
    category: 'ai',
    description: 'Gives the same contact and inputs to several agents (one job each) and waits until all have finished, or the time runs out.',
    ports: ['done', 'partial', 'failed'],
    fields: [
      { key: 'agents', label: 'Agents', kind: 'agents', required: true },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: 'Each agent’s declared inputs by name; the phone, name and language fill themselves.' },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 4320 },
    ],
    waits: true,
    channel: true,
  },

  // AI helpers (through the AI gateway)
  'ai.extract': {
    label: 'Extract fields',
    category: 'ai',
    description: 'Pulls named facts out of a text (a name, an order number, a date) into {{vars.<field>}}.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'fields', label: 'Fields to extract', kind: 'labels', required: true, help: 'Short names like order_number or city.' },
      { key: 'instruction', label: 'Hints', kind: 'textarea' },
    ],
  },
  'ai.summarize': {
    label: 'Summarize',
    category: 'ai',
    description: 'Shortens a text. The result is {{nodes.<id>.summary}}.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true },
      {
        key: 'style',
        label: 'Style',
        kind: 'select',
        default: 'short',
        options: [
          { value: 'short', label: 'One or two sentences' },
          { value: 'bullets', label: 'Bullet points' },
          { value: 'detailed', label: 'A short paragraph' },
        ],
      },
    ],
  },
  'ai.translate': {
    label: 'Translate',
    category: 'ai',
    description: 'Translates a text. The result is {{nodes.<id>.text}}.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true },
      { key: 'language', label: 'Translate into', kind: 'text', required: true, default: 'Hindi' },
    ],
  },
  'ai.sentiment': {
    label: 'Sentiment',
    category: 'ai',
    description: 'Reads the mood of a text. If the AI cannot be reached it takes "neutral", never a guess.',
    ports: ['positive', 'neutral', 'negative'],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'instruction', label: 'How to decide', kind: 'textarea' },
    ],
  },
  'ai.generate': {
    label: 'Write text',
    category: 'ai',
    description: 'Writes a message or a piece of text from your prompt. The result is {{nodes.<id>.text}}; it is not sent.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'prompt', label: 'What to write', kind: 'textarea', required: true },
      { key: 'context', label: 'Facts to use', kind: 'text', help: 'Text the writer may draw on, for example {{nodes.summary.summary}}.' },
      { key: 'maxChars', label: 'Up to (characters)', kind: 'number', default: 400 },
    ],
  },

  // More messages
  'whatsapp.media': {
    label: 'Send WhatsApp media',
    category: 'message',
    description: 'Sends an image or a document from a link, with a caption. Only inside the 24-hour window after the contact last wrote.',
    ports: ['ok', 'error'],
    fields: [
      {
        key: 'mediaKind',
        label: 'Type',
        kind: 'select',
        required: true,
        default: 'image',
        options: [
          { value: 'image', label: 'Image' },
          { value: 'document', label: 'Document' },
        ],
      },
      { key: 'url', label: 'Link (https)', kind: 'text', required: true },
      { key: 'caption', label: 'Caption', kind: 'textarea' },
      { key: 'filename', label: 'File name', kind: 'text', help: 'For documents, like menu.pdf.' },
    ],
    channel: true,
  },
  'whatsapp.buttons': {
    label: 'WhatsApp buttons',
    category: 'message',
    description: 'Asks a question with up to 3 reply buttons and waits for the tap. One exit per button, plus "timeout". Inside the 24-hour window.',
    ports: casePorts('buttons', 'timeout'),
    fields: [
      { key: 'body', label: 'Question', kind: 'textarea', required: true },
      { key: 'buttons', label: 'Buttons', kind: 'labels', required: true, help: 'One to three, up to 20 characters each.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 },
    ],
    waits: true,
    channel: true,
  },
  'email.send': {
    label: 'Send email',
    category: 'message',
    description: 'Sends a plain email through the platform’s mail sender. Nothing is sent while mail is switched off.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'to', label: 'To', kind: 'text', required: true, default: '{{contact.email}}' },
      { key: 'subject', label: 'Subject', kind: 'text', required: true },
      { key: 'body', label: 'Message', kind: 'textarea', required: true },
    ],
  },
  'notify.staff': {
    label: 'Notify staff',
    category: 'people',
    description: 'Puts a notification in the team’s bell, with a link to the run.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'title', label: 'Title', kind: 'text', required: true },
      { key: 'message', label: 'Details', kind: 'textarea' },
      {
        key: 'severity',
        label: 'Importance',
        kind: 'select',
        default: 'info',
        options: [
          { value: 'info', label: 'Info' },
          { value: 'warning', label: 'Warning' },
          { value: 'critical', label: 'Critical' },
        ],
      },
    ],
  },
  'human.approval': {
    label: 'Ask for approval',
    category: 'people',
    description: 'Parks the run until staff approve or reject it from the run view, or the time runs out.',
    ports: ['approved', 'rejected', 'timeout'],
    fields: [
      { key: 'title', label: 'What needs approval', kind: 'text', required: true },
      { key: 'details', label: 'Details for the approver', kind: 'textarea', help: 'Templates work: {{nodes.order.status}}, {{vars.reason}}.' },
      { key: 'approvals', label: 'Approvals needed', kind: 'number', default: 1, help: 'Any rejection ends it at once.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 2880 },
    ],
    waits: true,
  },

  // Store
  'store.order': {
    label: 'Look up order',
    category: 'store',
    description: 'Reads an order’s status by number. The order must belong to the contact’s phone.',
    ports: ['found', 'not_found'],
    fields: [{ key: 'order', label: 'Order number', kind: 'text', required: true, default: '{{trigger.data.order}}' }],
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
      { key: 'headers', label: 'Headers', kind: 'args', help: 'Values may use {{secrets.NAME}}: WORKFLOW_SECRET_NAME in the platform secrets.' },
      { key: 'body', label: 'Extra body fields', kind: 'args' },
    ],
  },

  // Second wave: flow, waiting, data
  'flow.dedupe': {
    label: 'Once per contact',
    category: 'flow',
    description: 'Lets a contact through the first time inside a window and sends repeats out of "repeat". It reads this workflow’s earlier runs, so nothing else is stored.',
    ports: ['first', 'repeat'],
    fields: [
      { key: 'window', label: 'Window (days)', kind: 'number', required: true, default: 30, help: '0 means ever: a contact is only ever "first" once.' },
      { key: 'key', label: 'Key', kind: 'text', help: 'Empty counts the whole workflow. Use {{trigger.data.order}} to allow once per order.' },
    ],
  },
  'flow.business_hours': {
    label: 'Wait for business hours',
    category: 'flow',
    description: 'Passes straight through inside your business hours (India time) and otherwise holds the run until they open.',
    ports: ['out'],
    fields: [
      { key: 'days', label: 'Days', kind: 'multiselect', required: true, options: DAYS, default: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
      { key: 'start', label: 'Opens (IST)', kind: 'text', required: true, default: '10:00', help: '24-hour HH:MM, like 09:30.' },
      { key: 'end', label: 'Closes (IST)', kind: 'text', required: true, default: '19:00', help: '24-hour HH:MM, later than the opening time.' },
    ],
    waits: true,
  },
  'wait.any': {
    label: 'Wait for the first of several',
    category: 'wait',
    description: 'Parks the run until any one of the events you pick arrives for this contact. One exit per event, plus "timeout".',
    ports: anyPorts,
    fields: [
      { key: 'events', label: 'Events', kind: 'multiselect', required: true, options: ANY_EVENTS, default: ['whatsapp.reply'] },
      { key: 'name', label: 'Custom event name', kind: 'text', help: 'Only if you pick "Custom event": the name an Emit event node uses.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 },
    ],
    waits: true,
  },
  'event.emit': {
    label: 'Emit event',
    category: 'flow',
    description: 'Raises a custom event for this contact. Another run of the same contact waiting on that name (Wait for event or Wait for the first of several) continues from it.',
    ports: ['out'],
    fields: [
      { key: 'name', label: 'Event name', kind: 'text', required: true, help: 'Letters, numbers, dots, dashes and underscores, like helpdesk.closed.' },
      { key: 'data', label: 'Data', kind: 'args', help: 'Values the waiting run can read as {{nodes.<id>.<name>}}.' },
    ],
  },
  'data.math': {
    label: 'Math',
    category: 'data',
    description: 'Works out a sum with + - * / % and brackets. Numbers and {{vars}} only; anything else is an error.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'expression', label: 'Expression', kind: 'text', required: true, help: 'For example ({{vars.total}} - {{vars.discount}}) * 1.18.' },
      { key: 'name', label: 'Save as', kind: 'text', required: true, help: 'The result becomes {{vars.<name>}}.' },
      { key: 'decimals', label: 'Round to (decimals)', kind: 'number', help: 'Empty keeps every decimal.' },
    ],
  },
  'data.random': {
    label: 'Random',
    category: 'data',
    description: 'Picks one of your values, or a whole number in a range, at random.',
    ports: ['out'],
    fields: [
      {
        key: 'mode',
        label: 'Pick',
        kind: 'select',
        required: true,
        default: 'pick',
        options: [
          { value: 'pick', label: 'one of my values' },
          { value: 'integer', label: 'a whole number in a range' },
        ],
      },
      { key: 'values', label: 'Values', kind: 'labels', help: 'For "one of my values".' },
      { key: 'min', label: 'From', kind: 'number', default: 1, help: 'For a range, included.' },
      { key: 'max', label: 'To', kind: 'number', default: 100, help: 'For a range, included.' },
      { key: 'name', label: 'Save as', kind: 'text', required: true, help: 'The result becomes {{vars.<name>}}.' },
    ],
  },
  'data.json': {
    label: 'JSON',
    category: 'data',
    description: 'Turns a JSON text into run values, or turns a run value into JSON text.',
    ports: ['ok', 'error'],
    fields: [
      {
        key: 'mode',
        label: 'Do',
        kind: 'select',
        required: true,
        default: 'parse',
        options: [
          { value: 'parse', label: 'Parse a JSON text' },
          { value: 'stringify', label: 'Stringify a run value' },
        ],
      },
      { key: 'source', label: 'JSON text', kind: 'text', help: 'For "parse", like {{nodes.call_api.body}}. A JSON object becomes one value per key unless you give a name.' },
      { key: 'variable', label: 'Run value', kind: 'text', help: 'For "stringify": the name of a value, like order or order.items.' },
      { key: 'name', label: 'Save as', kind: 'text', help: 'Keeps the whole result under {{vars.<name>}}. For "stringify" the default is <value>_json.' },
    ],
  },

  // Second wave: AI helpers (through the AI gateway)
  'ai.score': {
    label: 'Score',
    category: 'ai',
    description: 'Scores a text from 0 to 100 against your rubric and sorts it into hot, warm or cold. If the AI cannot be reached it takes "error", never a guess.',
    ports: ['hot', 'warm', 'cold', 'error'],
    fields: [
      { key: 'text', label: 'Text to score', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'rubric', label: 'Rubric', kind: 'textarea', required: true, help: 'What makes a high score, in plain words.' },
      { key: 'hot', label: 'Hot from', kind: 'number', default: 70, help: 'A score at or above this is hot.' },
      { key: 'warm', label: 'Warm from', kind: 'number', default: 40, help: 'At or above this (and below hot) is warm; the rest is cold.' },
      saveAs('Keeps the score as {{vars.<name>}}.'),
    ],
  },
  'ai.decide': {
    label: 'Decide yes or no',
    category: 'ai',
    description: 'Answers a yes/no question about a text. When the AI is unsure or cannot be reached it takes "unsure".',
    ports: ['yes', 'no', 'unsure'],
    fields: [
      { key: 'question', label: 'Question', kind: 'textarea', required: true, help: 'For example: Is the customer asking for a refund?' },
      { key: 'text', label: 'Text to read', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
    ],
  },
  'ai.answer': {
    label: 'Answer a question',
    category: 'ai',
    description: 'Answers a customer’s question from the store’s details and matching products, only from those facts. "unsure" when they do not cover it or the AI is not sure.',
    ports: ['answered', 'unsure'],
    fields: [
      { key: 'question', label: 'Question', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'instruction', label: 'Style', kind: 'textarea', help: 'Optional: tone or rules, like "short, friendly, in the customer’s language".' },
      { key: 'minConfidence', label: 'Answer only when at least this sure', kind: 'number', default: 60, help: '0 to 100.' },
    ],
  },
  'ai.moderate': {
    label: 'Check a message',
    category: 'ai',
    description: 'Sorts a message into safe, abusive or spam. If the AI cannot be reached it takes "safe".',
    ports: ['safe', 'abusive', 'spam'],
    fields: [{ key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}', help: 'The message to check, usually the customer’s last reply.' }],
  },

  // Second wave: contact and store
  'contact.check': {
    label: 'Can we reach them?',
    category: 'contact',
    description: 'Checks the contact: opted out, suppressed, handed to a person, outreach off for this number, and for the channel you pick, consent, DND and the calling window. The reason is in the output.',
    ports: ['ok', 'blocked'],
    fields: [
      {
        key: 'channel',
        label: 'For',
        kind: 'select',
        required: true,
        default: 'any',
        help: 'WhatsApp also needs consent; SMS and calls are held back by DND; a call needs the calling window.',
        options: [
          { value: 'any', label: 'any contact' },
          { value: 'whatsapp', label: 'a WhatsApp message' },
          { value: 'sms', label: 'an SMS' },
          { value: 'call', label: 'a phone call' },
        ],
      },
    ],
  },
  'store.payment_link': {
    label: 'Send payment link',
    category: 'store',
    description: 'Texts the customer a secure payment link for their unpaid order. The same checks, limits and test mode as the Send payment link tool.',
    ports: ['ok', 'error'],
    fields: [],
    channel: true,
  },
  'store.review_request': {
    label: 'Ask for a review',
    category: 'store',
    description: 'Sends the customer a personal link to review a product from their delivered order, on WhatsApp.',
    ports: ['ok', 'error'],
    fields: [{ key: 'product', label: 'Product id', kind: 'text', help: 'Empty picks the first product they have not reviewed.' }],
    channel: true,
  },
  'store.track_shipment': {
    label: 'Track shipment',
    category: 'store',
    description: 'Reads the courier status and expected delivery of an order. Only an order that belongs to the contact’s phone.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'order', label: 'Order number', kind: 'text', default: '{{trigger.data.order}}', help: 'Empty uses the run’s own order.' },
      saveAs('Keeps the tracking details as {{vars.<name>}}.'),
    ],
  },
  'store.product_search': {
    label: 'Search products',
    category: 'store',
    description: 'Searches the store catalog. "found" when something matches, "none" when nothing does.',
    ports: ['found', 'none', 'error'],
    fields: [
      { key: 'query', label: 'Search for', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'limit', label: 'Up to (products)', kind: 'number', default: 5, help: '1 to 8.' },
      saveAs('Keeps the matches as {{vars.<name>}}.'),
    ],
  },
  'store.product_link': {
    label: 'Send product link',
    category: 'store',
    description: 'Sends the link to a product page on WhatsApp. Only inside the 24-hour window after the contact last wrote.',
    ports: ['ok', 'error'],
    fields: [{ key: 'product', label: 'Product id or slug', kind: 'text', required: true, help: 'From a product search, like {{vars.found.products.0.id}}.' }],
    channel: true,
  },
  'store.checkout_link': {
    label: 'Send checkout link',
    category: 'store',
    description: 'Sends the customer a link back to their cart or checkout, on WhatsApp or SMS.',
    ports: ['ok', 'error'],
    fields: [
      {
        key: 'via',
        label: 'Send on',
        kind: 'select',
        default: 'whatsapp',
        help: 'WhatsApp needs the customer’s consent; SMS uses the cart template.',
        options: [
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'sms', label: 'SMS' },
        ],
      },
    ],
    channel: true,
  },
  'store.cod_confirm': {
    label: 'Record COD answer',
    category: 'store',
    description: 'Writes on the order whether the customer confirmed or refused their cash-on-delivery order. It never cancels or ships anything.',
    ports: ['ok', 'error'],
    fields: [
      {
        key: 'confirmed',
        label: 'The customer',
        kind: 'select',
        required: true,
        default: 'yes',
        options: [
          { value: 'yes', label: 'confirmed the order' },
          { value: 'no', label: 'refused the order' },
        ],
      },
      { key: 'note', label: 'Note', kind: 'text', help: 'Their reason in their own words, like {{nodes.last_reply.text}}.' },
    ],
  },
  'support.ticket': {
    label: 'Open support ticket',
    category: 'store',
    description: 'Opens a support ticket for your team with a summary, so a person follows up.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'summary', label: 'Summary', kind: 'textarea', required: true, default: '{{nodes.last_reply.text}}', help: 'What the customer said and needs, so the team can pick it up. An open ticket for the same customer is reused.' },
      { key: 'priority', label: 'Priority', kind: 'select', default: 'medium', options: PRIORITY_OPTIONS },
    ],
  },
  'human.task': {
    label: 'Assign a task',
    category: 'people',
    description: 'Puts a task in the team’s bell and parks the run until a staff member marks it done in the run view, or the time runs out.',
    ports: ['done', 'timeout'],
    fields: [
      { key: 'title', label: 'What needs doing', kind: 'text', required: true },
      { key: 'details', label: 'Details', kind: 'textarea', help: 'Templates work: {{nodes.last_reply.text}}.' },
      { key: 'assignee', label: 'For', kind: 'text', help: 'A name or team, shown in the notification. Anyone on staff can mark it done.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 2880 },
    ],
    waits: true,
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
