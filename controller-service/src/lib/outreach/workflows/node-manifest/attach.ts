import { TOOL_MANIFEST } from '../../agent/tool-manifest'
import type { FieldSpec, NodeSpec } from './types'

// Sub-nodes (infra/docs/plans/WORKFLOW_BUILDER_NODES.md): an AI Agent and speech engines under a call, tools under an agent. They are
// never steps of a run; the call compiles them into its job when it dials. Imports only the tool manifest, never the catalog and its handlers.

/** What a tool node says it does, in plain words (the catalog's descriptions are written for the model). */
const TOOL_TEXT: Record<string, [label: string, description: string]> = {
  getLead: ['Read the lead', 'Lets the agent look up what is known about the person it is talking to.'],
  updateLead: ['Update the lead', 'Lets the agent save details it learns on the call to the lead.'],
  recordConsent: ['Record consent', 'Lets the agent record that the person agreed to be messaged on WhatsApp.'],
  markOutcome: ['Mark the outcome', 'Lets the agent mark how the lead responded.'],
  logOutcome: ['Log an outcome', 'Lets the agent log how the conversation went.'],
  getSiteStatus: ['Check the site status', "Lets the agent check whether the lead's preview site is ready."],
  startPreview: ['Start the preview', 'Lets the agent start building the preview site.'],
  addDetails: ['Add business details', 'Lets the agent save business details the person gives, and see what is still missing.'],
  setAccountEmail: ['Set the account email', 'Lets the agent save the email address for the account.'],
  requestChange: ['Request a site change', 'Lets the agent pass on a change the person wants on the site.'],
  publishSite: ['Publish the site', 'Lets the agent publish the site when the person agrees.'],
  sendLink: ['Send a link', 'Lets the agent send the person a link on WhatsApp.'],
  sendWhatsAppTemplate: ['Send a WhatsApp template', 'Lets the agent send an approved WhatsApp message.'],
  readMessages: ['Read recent messages', 'Lets the agent read the latest messages with this person.'],
  scheduleCallback: ['Schedule a callback', 'Lets the agent book a time to call back.'],
  scheduleFollowUp: ['Schedule a follow-up', 'Lets the agent schedule a follow-up message.'],
  endCall: ['End call', 'Lets the agent hang up politely.'],
  switchLanguage: ['Switch language', 'Lets the agent continue the call in another language.'],
  getJob: ['Read the job', 'Lets the agent read what this call is about and which outcomes it may record.'],
  setOutcome: ['Set the outcome', 'Lets the agent record how the call ended; with outcome exits, that picks the exit.'],
  getOrder: ['Look up an order', 'Lets the agent read an order.'],
  findOrders: ['Find orders', "Lets the agent find the person's recent orders."],
  trackShipment: ['Track a shipment', 'Lets the agent check where an order is.'],
  confirmCodOrder: ['Confirm a COD order', 'Lets the agent confirm or cancel a cash on delivery order.'],
  sendReviewLink: ['Send a review link', 'Lets the agent send a link to review an order.'],
  recordRating: ['Record a rating', 'Lets the agent save a rating the person gives.'],
  getReviewStatus: ['Check review status', 'Lets the agent check whether the person already reviewed.'],
  getAbandonedCheckout: ['Read the abandoned cart', 'Lets the agent read the checkout the person left.'],
  sendCheckoutLink: ['Send the checkout link', 'Lets the agent send a link back to the checkout.'],
  sendPaymentLink: ['Send a payment link', 'Lets the agent send a link to pay.'],
  checkDelivery: ['Check delivery', 'Lets the agent check whether delivery reaches a pincode.'],
  searchProducts: ['Search products', 'Lets the agent search the store catalog.'],
  getProduct: ['Read a product', 'Lets the agent read one product.'],
  sendProductLink: ['Send a product link', 'Lets the agent send a link to a product.'],
  getStoreInfo: ['Read store info', 'Lets the agent read the store policies and contact details.'],
  createSupportTicket: ['Create a support ticket', 'Lets the agent open a support ticket.'],
  createStaffTask: ['Create a staff task', 'Lets the agent ask the team to do something.'],
  sendSms: ['Send an SMS', 'Lets the agent send a text message.'],
  getStoreStatus: ['Read the store status', "Lets the agent read the store's overall status."],
  getSetupChecklist: ['Read the setup checklist', 'Lets the agent read what is left to set up.'],
  getKybStatus: ['Read the KYB status', "Lets the agent read the status of the store's verification."],
  getWalletStatus: ['Read the wallet', "Lets the agent read the store's wallet balance."],
  getPlanOptions: ['Read plan options', 'Lets the agent read the plans the store can pick.'],
  sendOwnerLink: ['Send the owner a link', 'Lets the agent send the owner a link to a setup page.'],
  createOwnerTicket: ['Create an owner ticket', 'Lets the agent open a ticket for the owner.'],
}

const humanize = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, c => c.toUpperCase())

const FILLER: FieldSpec = { key: 'filler', label: 'Filler line', kind: 'text', help: 'Said while the tool runs, on calls in the language it is written in' }
const TIMEOUT: FieldSpec = { key: 'timeoutSeconds', label: 'Time limit (seconds)', kind: 'number' }
const RUNTIME: FieldSpec = {
  key: 'runtime',
  label: 'Runs',
  kind: 'select',
  default: 'wait',
  options: [
    { value: 'wait', label: 'While the caller waits' },
    { value: 'background', label: 'In the background' },
  ],
  help: 'In the background the agent hears "started" at once and is told the result when it ends; after a hang-up the result stays on the run.',
}

/**
 * Catalog tools that decide nothing for the talk (ToolDef.quiet): the agent says its line and the tool runs behind it.
 * A workflow node doing one of their jobs under its name runs as quietly (attach.ts). Kept equal to the catalog by a test.
 */
export const QUIET_TOOLS: ReadonlySet<string> = new Set(['addDetails', 'askTeam', 'logOutcome', 'recordConsent', 'requestChange', 'setAccountEmail', 'startPreview', 'updateLead'])

/** Tools whose result changes how the call goes on in the same turn: never in the background. */
export const SYNC_ONLY_TOOLS: ReadonlySet<string> = new Set(['endCall', 'switchLanguage', 'scheduleCallback', 'recordConsent', 'markOutcome', 'logOutcome', 'setOutcome', 'getJob'])

/** One tool.<name> per catalog tool the voice channel can use. Always-on tools (opt-out, hand-off, team question) need no node. */
const builtinTools = (): Record<string, NodeSpec> => {
  const out: Record<string, NodeSpec> = {}
  for (const [name, t] of Object.entries(TOOL_MANIFEST)) {
    if (!t.channels.includes('voice') || t.mandatory) continue
    const [label, description] = TOOL_TEXT[name] ?? [humanize(name), `Lets the agent use ${humanize(name).toLowerCase()}.`]
    out[`tool.${name}`] = {
      label,
      category: 'tool',
      description,
      ports: [],
      subNode: 'tool',
      builtinTool: name,
      // A write the controller started always finishes; off only lets the call go on and hear the result later.
      fields: [
        FILLER,
        TIMEOUT,
        { key: 'cancelOnInterrupt', label: 'Wait for the result', kind: 'boolean', default: true, help: 'Off: the conversation goes on while it runs and the agent hears the result later.' },
        ...(SYNC_ONLY_TOOLS.has(name) ? [] : [RUNTIME]),
      ],
    }
  }
  return out
}

export const TOOL_NAME = /^[a-z][a-zA-Z0-9_]{1,39}$/

/** One field a Structured Output asks for. */
export interface OutputField {
  name: string
  type: 'string' | 'number' | 'boolean' | 'date'
  description: string
  /** The allowed values of a choice; empty: any. */
  values: string[]
}
export const OUTPUT_FIELD_TYPES = ['string', 'number', 'boolean', 'date'] as const
const OUTPUT_FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/

/** The rows of a Structured Output's `fields` as unique, valid fields (bad rows are dropped, at most 20). */
export function outputFields(v: unknown): OutputField[] {
  const out: OutputField[] = []
  const seen = new Set<string>()
  for (const row of Array.isArray(v) ? v : []) {
    if (!row || typeof row !== 'object') continue
    const o = row as Record<string, unknown>
    const name = typeof o.name === 'string' ? o.name.trim() : ''
    if (!OUTPUT_FIELD_NAME.test(name) || seen.has(name)) continue
    seen.add(name)
    const raw = Array.isArray(o.values) ? o.values : typeof o.values === 'string' ? o.values.split(',') : []
    out.push({
      name,
      type: (OUTPUT_FIELD_TYPES as readonly unknown[]).includes(o.type) ? (o.type as OutputField['type']) : 'string',
      description: typeof o.description === 'string' ? o.description.trim().slice(0, 200) : '',
      values: [...new Set(raw.map(x => String(x ?? '').trim()).filter(Boolean))].slice(0, 20),
    })
    if (out.length >= 20) break
  }
  return out
}

/** Models an AI Agent may pick; voice-service keeps its own allowlist (config.py LLM_MODELS). */
export const AGENT_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5'] as const
export const LLM_OPTIONS = [
  { value: 'default', label: 'Default (Claude Haiku 5.5)' },
  { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
]
export const SPEECH_ENGINES = ['sarvam', 'azure'] as const
export const SPEECH_PROVIDERS = [
  { value: 'auto', label: 'Providers setting' },
  { value: 'sarvam', label: 'Sarvam' },
  { value: 'azure', label: 'Azure AI Speech' },
]

const EFFORT_OPTIONS = [
  { value: 'default', label: 'Default (low)' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]

const STT_FIELDS: FieldSpec[] = [
  { key: 'provider', label: 'Provider', kind: 'select', default: 'auto', options: SPEECH_PROVIDERS, help: 'The other provider still takes over when this one cannot start.' },
  { key: 'language', label: 'Language', kind: 'text', help: "e.g. hi or en; empty: the call's language." },
  { key: 'model', label: 'Model', kind: 'text', help: 'Sarvam: saaras:v4 or saaras:v3; empty: the Providers setting.' },
  {
    key: 'mode',
    label: 'Mode',
    kind: 'select',
    default: 'auto',
    options: [
      { value: 'auto', label: 'Providers setting' },
      { value: 'transcribe', label: 'Transcribe' },
      { value: 'translate', label: 'Translate to English' },
      { value: 'verbatim', label: 'Verbatim' },
      { value: 'translit', label: 'Transliterate' },
      { value: 'codemix', label: 'Code-mixed' },
    ],
    help: 'Sarvam only.',
  },
]
const TTS_FIELDS: FieldSpec[] = [
  { key: 'provider', label: 'Provider', kind: 'select', default: 'auto', options: SPEECH_PROVIDERS, help: 'The other provider still takes over when this one cannot start.' },
  { key: 'voice', label: 'Voice', kind: 'text', help: 'A Sarvam speaker like priya, or an Azure voice like hi-IN-SwaraNeural; empty: the Providers voice for the language.' },
  { key: 'language', label: 'Language', kind: 'text', help: "e.g. hi or en; empty: the call's language." },
  { key: 'model', label: 'Model', kind: 'text', help: 'Sarvam: bulbul:v4-flash or bulbul:v3; empty: the voice decides.' },
  { key: 'speed', label: 'Speed', kind: 'number', help: '0.5 to 2; empty: 1.05.' },
]

export const ATTACH_NODES: Record<string, NodeSpec> = {
  'agent.voice': {
    label: 'AI Agent',
    category: 'ai',
    description: 'The listen, think and act loop of the call it is attached to: which agent it is, its prompt, model and memory, what it says first, and which tools it has.',
    ports: [],
    subNode: 'agent',
    slots: { tool: null },
    fields: [
      { key: 'skillId', label: 'Agent', kind: 'skill', required: true },
      { key: 'instruction', label: 'Instruction', kind: 'textarea', help: "Added to the agent's prompt for this call." },
      { key: 'greeting', label: 'Greeting', kind: 'textarea', help: "What it says first. Empty keeps the agent's own greeting." },
      { key: 'language', label: 'Language', kind: 'text', help: 'e.g. {{input.language}}; empty: the agent decides.' },
      { key: 'context', label: 'What the agent knows', kind: 'args', fillFromInputs: true, help: 'Name → value or expression. Empty: every workflow input.' },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: "Values for the agent's declared inputs." },
      { key: 'model', label: 'Model', kind: 'select', default: 'default', options: LLM_OPTIONS, help: 'Faster models answer sooner on a call.' },
      {
        key: 'effort',
        label: 'Thinking effort',
        kind: 'select',
        default: 'default',
        options: EFFORT_OPTIONS,
        help: 'More effort answers later; low suits a phone call.',
      },
      { key: 'maxTokens', label: 'Longest reply (tokens)', kind: 'number', help: '100 to 1000; empty: 400.' },
      {
        key: 'memory',
        label: 'Memory',
        kind: 'select',
        default: 'contact',
        options: [
          { value: 'contact', label: 'What earlier calls learnt about them' },
          { value: 'workflow', label: 'That, plus a workflow memory' },
          { value: 'none', label: 'Start fresh every call' },
        ],
      },
      { key: 'memoryKey', label: 'Memory name', kind: 'text', showIf: { key: 'memory', in: ['workflow'] }, help: 'The memory Read memory and Write memory use (empty: the default one). The call summary is added to it when the call ends.' },
      { key: 'maxToolCallsPerTurn', label: 'Tool calls per turn', kind: 'number', default: 3, help: 'How many tools it may call before it answers.' },
    ],
    deprecated: { replacedBy: 'ai_agent' },
  },
  'voice.stt': {
    label: 'Speech-to-text',
    category: 'voice',
    description: 'How the call hears the caller: the speech recognition provider, language and model. Empty fields keep Settings › Providers.',
    ports: [],
    subNode: 'stt',
    fields: STT_FIELDS,
    deprecated: { replacedBy: 'speech_to_text' },
  },
  'voice.tts': {
    label: 'Text-to-speech',
    category: 'voice',
    description: 'How the call sounds: the speech provider, voice, language, model and speed. Empty fields keep Settings › Providers.',
    ports: [],
    subNode: 'tts',
    fields: TTS_FIELDS,
    deprecated: { replacedBy: 'text_to_speech' },
  },
  // The n8n-style sub-nodes (infra/docs/plans/WORKFLOW_N8N_NODES.md §3): they hang under an AI Agent or a Phone Call and never run as steps.
  chat_model: {
    label: 'Chat Model',
    category: 'ai',
    description: "The model an AI Agent thinks with, through the AI gateway: which model, how hard it thinks and how long its replies are. Without one the agent uses the default.",
    ports: [],
    subNode: 'model',
    fields: [
      { key: 'model', label: 'Model', kind: 'select', default: 'default', options: LLM_OPTIONS, help: 'Faster models answer sooner on a call.' },
      { key: 'effort', label: 'Thinking effort', kind: 'select', default: 'default', options: EFFORT_OPTIONS, help: 'More effort answers later; low suits a phone call.' },
      { key: 'maxTokens', label: 'Reply length (tokens)', kind: 'number', help: '100 to 1000; empty: 400.' },
    ],
  },
  structured_output: {
    label: 'Structured Output',
    category: 'ai',
    description:
      'The fields the conversation must return: a name, a type, what it means and, when it is a choice, the values allowed. On a call they become the Phone Call output ({{nodes.<call>.output.<name>}}); a field called outcome with allowed values is what the agent records as the call outcome. On an agent that runs as a step they are the shape of its answer.',
    ports: [],
    subNode: 'output',
    fields: [
      { key: 'fields', label: 'Fields', kind: 'output_fields', required: true, help: 'Names use letters, numbers and _, starting with a letter. Allowed values: the answer must be one of them. On a call, a text field with allowed values (other than outcome) is kept as a flag on the call and the contact, and later runs read it as {{lead.flags.<name>}}.' },
      { key: 'instruction', label: 'How to fill it in', kind: 'textarea', help: 'Optional rules for reading the conversation, like "callbackAt is the time they asked to be called, in their time zone".' },
    ],
  },
  speech_to_text: { label: 'Speech-to-text', category: 'voice', description: 'How the call hears the caller: the speech recognition provider, language and model. Empty fields keep Settings › Providers.', ports: [], subNode: 'stt', fields: STT_FIELDS },
  text_to_speech: { label: 'Text-to-speech', category: 'voice', description: 'How the call sounds: the speech provider, voice, language, model and speed. Empty fields keep Settings › Providers.', ports: [], subNode: 'tts', fields: TTS_FIELDS },
  ...builtinTools(),
  'tool.http': {
    label: 'Call a web service',
    category: 'tool',
    description: 'Lets the agent make one request to a web service through a connection, and hear the answer.',
    ports: [],
    subNode: 'tool',
    fields: [
      { key: 'name', label: 'Name', kind: 'text', required: true, help: 'What the agent calls it: letters, numbers and _, starting with a lowercase letter.' },
      { key: 'description', label: 'When to use it', kind: 'textarea', required: true, help: 'Tells the agent when this tool is the right one.' },
      { key: 'connectionId', label: 'Connection', kind: 'connection' },
      {
        key: 'method',
        label: 'Method',
        kind: 'select',
        default: 'GET',
        options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => ({ value: m, label: m })),
      },
      { key: 'url', label: 'URL', kind: 'text', required: true, help: 'https only. With a connection, a path is added to its base URL.' },
      { key: 'headers', label: 'Headers', kind: 'args' },
      { key: 'body', label: 'Body', kind: 'textarea', aiWrite: false, help: 'JSON sent with POST, PUT and PATCH; the agent-filled values are added to it.' },
      { key: 'params', label: 'What the agent fills in', kind: 'args', help: 'Name → what the agent should put there. These go in the query (GET, DELETE) or the body.' },
      FILLER,
      { ...TIMEOUT, default: 5 },
      RUNTIME,
    ],
  },
  'tool.event': {
    label: 'Raise a call event',
    category: 'tool',
    description: 'Lets the agent raise a named event mid-call. A "When the call raises an event" node with the same name runs its steps while the call goes on.',
    ports: [],
    subNode: 'tool',
    fields: [
      { key: 'name', label: 'Event name', kind: 'text', required: true, help: 'What the agent calls it, and what the waiting node listens for: letters, numbers and _, starting with a lowercase letter.' },
      { key: 'description', label: 'When to raise it', kind: 'textarea', required: true, help: 'Tells the agent when to raise this event.' },
      { key: 'params', label: 'What the agent fills in', kind: 'args', help: 'Name → what the agent should put there. The waiting node gets them as data.' },
    ],
  },
  'tool.workflow': {
    label: 'Run a workflow',
    category: 'tool',
    description: "Lets the agent run another workflow (one that starts with \"Called by another workflow\"); that workflow's inputs are what the agent fills in.",
    ports: [],
    subNode: 'tool',
    fields: [
      { key: 'workflowId', label: 'Workflow', kind: 'workflow', required: true },
      { key: 'name', label: 'Name', kind: 'text', help: "What the agent calls it. Empty: made from the workflow's name." },
      { key: 'description', label: 'When to use it', kind: 'textarea', help: "Empty: the workflow's description." },
      FILLER,
      { ...TIMEOUT, default: 10 },
      RUNTIME,
    ],
  },
}

// Call Workflow Tool: the same tool as tool.workflow, under its n8n name.
ATTACH_NODES.workflow_tool = {
  ...ATTACH_NODES['tool.workflow'],
  label: 'Call Workflow Tool',
  description: "Lets the agent run another workflow (one that starts with \"Called by another workflow\"); that workflow's inputs are what the agent fills in.",
}

// Retired tool types, upgraded by migrate/ai-voice.ts. The other builtin tool.* belong to the nodes that replace them.
const RETIRED_TOOLS: Record<string, string> = {
  'tool.endCall': 'phone_call',
  'tool.switchLanguage': 'phone_call',
  'tool.event': 'call_flow',
  'tool.workflow': 'workflow_tool',
  'tool.markOutcome': 'structured_output',
  'tool.setOutcome': 'structured_output',
  'tool.logOutcome': 'structured_output',
  'tool.scheduleCallback': 'structured_output',
}
for (const [type, replacedBy] of Object.entries(RETIRED_TOOLS)) if (ATTACH_NODES[type]) ATTACH_NODES[type] = { ...ATTACH_NODES[type], deprecated: { replacedBy } }
