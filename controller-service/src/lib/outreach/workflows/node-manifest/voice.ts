import type { VoiceEngine } from '../../agent/types'
import { forOps, serviceFields, TOOL_FIELDS } from './ops'
import { needContact, type FieldSpec, type NodeSpec, type OperationSpec, type SubNodeKind } from './types'

/** Exits of a call in `outcomes` mode that are always there; a declared outcome never repeats one. `timeout`: the call never reported back in time. */
export const CALL_EXITS = ['ended', 'no_answer', 'voicemail', 'busy', 'failed', 'timeout'] as const

/** An outcome label as the code setOutcome takes: a lowercase slug of at most 40 characters, starting with a letter ('' when none can be made). */
export const outcomeSlug = (label: unknown): string => {
  const s = String(label ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^[0-9_]+/, '').slice(0, 40).replace(/_+$/, '')
  return s
}

/** The declared outcomes of a call config as unique, non-empty slugs. */
export const callOutcomes = (config: Record<string, unknown>): string[] => {
  const raw = Array.isArray(config.outcomes) ? config.outcomes : []
  return [...new Set(raw.map(outcomeSlug).filter(Boolean))]
}

export const callPorts = (config: Record<string, unknown>): string[] =>
  config.exits === 'outcomes' ? [...new Set([...callOutcomes(config), ...CALL_EXITS])] : ['answered', 'no_answer', 'failed']

/** What a call takes under it: one AI Agent, one Speech-to-text, one Text-to-speech. */
export const CALL_SLOTS: Partial<Record<SubNodeKind, number | null>> = { agent: 1, stt: 1, tts: 1 }

/** Who talks on a call (infra/docs/plans/AI_GATEWAY_REALTIME.md §3): the speech pipeline, or Gemini Live over the AI gateway. */
const engineFields = (op: string): FieldSpec[] => {
  const live = { show: { operation: [op], voiceEngine: ['gemini_live'] } }
  return [
    {
      key: 'voiceEngine',
      label: 'Voice engine',
      kind: 'select',
      default: 'pipeline',
      displayOptions: forOps([op]),
      options: [
        { value: 'pipeline', label: 'Speech pipeline (Sarvam / Azure + Claude)' },
        { value: 'gemini_live', label: 'Gemini Live (speech to speech)' },
      ],
      help: 'Gemini Live hears and speaks in one model, so Speech-to-text and Text-to-speech under the call go unused. The prompt, tools and output stay the same.',
    },
    { key: 'liveModel', label: 'Live model', kind: 'select', loadOptions: 'live_models', dependsOn: ['voiceEngine'], displayOptions: live, help: 'From the AI gateway’s active providers. Empty: the default model.' },
    { key: 'liveVoice', label: 'Live voice', kind: 'text', displayOptions: live, help: 'A Gemini voice name, like Kore. Empty: the model’s default voice.' },
  ]
}

const PROVIDER_SLUG = /^[a-z0-9][a-z0-9_-]{0,39}$/
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/
const VOICE_NAME = /^[A-Za-z][A-Za-z0-9 _.-]{0,59}$/

/** A call node's engine for its session: only Gemini Live; a model (`<provider>:<model>`, split at the first ':') or voice that does not parse is left out. */
export function voiceEngineOf(config: Record<string, unknown>): VoiceEngine | null {
  if (config.voiceEngine !== 'gemini_live') return null
  const out: VoiceEngine = { kind: 'gemini_live' }
  const pick = typeof config.liveModel === 'string' ? config.liveModel.trim() : ''
  const at = pick.indexOf(':')
  const provider = at > 0 ? pick.slice(0, at) : ''
  const model = at > 0 ? pick.slice(at + 1) : ''
  if (PROVIDER_SLUG.test(provider) && MODEL_ID.test(model)) Object.assign(out, { provider, model })
  const voice = typeof config.liveVoice === 'string' ? config.liveVoice.trim() : ''
  if (VOICE_NAME.test(voice)) out.voice = voice
  return out
}

/** Conversation fields older calls kept on the call itself; an attached AI Agent's own win (nodes/voice.ts bindCall). */
export const LEGACY_CALL_FIELDS = ['skillId', 'context', 'language', 'instruction', 'inputs'] as const

const LAST_CALL_OUTPUTS: NonNullable<NodeSpec['outputs']> = [
  { key: 'found', type: 'boolean', help: 'False when there was no call in the window.' },
  { key: 'callId', type: 'string', help: 'The call.' },
  { key: 'at', type: 'string', help: 'When it was placed (ISO time).' },
  { key: 'answered', type: 'boolean', help: 'True when the contact picked up.' },
  { key: 'status', type: 'string', help: 'completed, no_answer, busy, voicemail or failed.' },
  { key: 'outcome', type: 'string', help: 'What the agent recorded (interested, callback and so on).' },
  { key: 'summary', type: 'string', help: 'The call summary, when there is one.' },
  { key: 'transcriptText', type: 'string', help: 'The turns as "Agent: …" and "Caller: …" lines; phone numbers masked.' },
  { key: 'callbackAt', type: 'string', help: 'When the lead asked to be called back (ISO time), else null.' },
  { key: 'duration', type: 'number', help: 'Seconds connected.' },
]

const CALL_EVENT_OUTPUTS: NonNullable<NodeSpec['outputs']> = [
  { key: 'name', type: 'string', help: 'The event name.' },
  { key: 'data', type: 'object', help: 'What the agent filled in.' },
  { key: 'callId', type: 'string', help: 'The call that raised it, or that ended.' },
  { key: 'timedOut', type: 'boolean', help: 'True on the timeout exit.' },
]

/** What a Phone Call or an Answer call puts out. The first group is the n8n-style item; the rest keep what older calls offered. */
export const PHONE_OUTPUTS: NonNullable<NodeSpec['outputs']> = [
  { key: 'status', type: 'string', help: 'answered, no_answer, busy, voicemail, failed or timeout.' },
  { key: 'durationSec', type: 'number', help: 'Seconds connected.' },
  { key: 'transcript', type: 'array', help: 'Turns as {role: agent|caller, text, offsetS, interrupted}; phone numbers masked.' },
  { key: 'summary', type: 'string', help: 'The call summary, when there is one.' },
  { key: 'output', type: 'object', help: "What the AI Agent's Structured Output collected, by field name (outcome, callbackAt, …); {} without one." },
  { key: 'callId', type: 'string', help: 'The call; after a switch of language, the ring-back.' },
  { key: 'answered', type: 'boolean', help: 'True when the contact picked up.' },
  { key: 'outcome', type: 'string', help: 'The outcome field of the output, else what the call recorded (interested, callback and so on).' },
  { key: 'callbackAt', type: 'string', help: 'When the lead asked to be called back (ISO time), else null.' },
  { key: 'transcriptText', type: 'string', help: 'The same turns as "Agent: …" and "Caller: …" lines.' },
  { key: 'transcriptTruncated', type: 'boolean', help: 'True when only the latest turns of a long call are kept.' },
  { key: 'backgroundResults', type: 'array', help: 'What background tools reported during the call, as {tool, ok, text, told}; absent when none ran.' },
  { key: 'hangupBy', type: 'string', help: 'caller, agent, system or operator.' },
  { key: 'cutOff', type: 'boolean', help: 'True when the line went, on their side or ours, before the call reached an outcome.' },
  { key: 'endReason', type: 'string', help: 'Why the call ended.' },
  { key: 'error', type: 'string', help: 'The error of a failed call.' },
  { key: 'hasRecording', type: 'boolean', help: 'True when a recording was stored.' },
]

const PHONE_OPERATIONS: readonly OperationSpec[] = [
  { value: 'place', label: 'Place call', description: 'Calls a phone number and waits for the call to end.', noTool: true, waits: true },
  { value: 'end', label: 'End call', description: 'Hangs up the call this agent is on, politely.' },
  { value: 'switch_language', label: 'Switch language', description: 'Continues the call in another language.' },
]

const CALL_FLOW_OPERATIONS: readonly OperationSpec[] = [
  { value: 'answer', label: 'Answer call', description: 'Answers an incoming call and waits for it to end.', noTool: true, waits: true, ports: ['out'] },
  { value: 'last', label: 'Get last call', description: "Reads the contact's latest call: how it ended, its summary and transcript.", noTool: true, ports: ['found', 'none'], outputs: LAST_CALL_OUTPUTS },
  { value: 'wait_event', label: 'Wait for a call event', description: 'Waits until the call of this run raises an event, or ends.', noTool: true, waits: true, ports: ['event', 'ended', 'timeout'], outputs: CALL_EVENT_OUTPUTS },
  { value: 'callback', label: 'Wait to call back', description: 'Waits until the time the lead asked to be called back, else a set number of minutes.', noTool: true, waits: true, ports: ['out'], outputs: [{ key: 'until', type: 'string', help: 'When the run went on (ISO time).' }] },
  { value: 'raise_event', label: 'Raise a call event', description: 'Raises a named event mid-call; a Call Flow "Wait for a call event" with the same name runs its steps while the call goes on.', ports: ['out'] },
]

const CONTACT_VOICE_NODES: Record<string, NodeSpec> = needContact({
  // Voice
  'call.place': {
    label: 'Call',
    category: 'voice',
    description: 'Telephony only: calls a phone number and waits for the call to end (inside the calling window; DND and attempt limits apply). An AI Agent attached under it does the talking; Speech-to-text and Text-to-speech under it pick the speech engines.',
    ports: callPorts,
    slots: CALL_SLOTS,
    fields: [
      { key: 'to', label: 'To (phone)', kind: 'phone', help: 'Empty: the number the run is about.' },
      {
        key: 'exits',
        label: 'Exits',
        kind: 'select',
        default: 'classic',
        options: [
          { value: 'classic', label: 'Answered / no answer / failed' },
          { value: 'outcomes', label: 'One exit per outcome' },
        ],
      },
      { key: 'outcomes', label: 'Outcomes', kind: 'labels', showIf: { key: 'exits', in: ['outcomes'] }, help: 'One exit each. The agent records one with setOutcome; a call that ends without one takes "ended".' },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 60 },
      { key: 'callbackWorkflowId', label: 'When they call back', kind: 'workflow', help: 'A workflow that starts with "Called by another workflow" and answers the call. An "Incoming call" workflow can hand a returning caller to it ({{trigger.data.lastCall.callbackWorkflowId}}).' },
    ],
    waits: true,
    channel: true,
    outputs: [
      { key: 'callId', help: 'The call; after a switch of language, the ring-back.' },
      { key: 'callbackAt', help: 'When the lead asked to be called back (ISO time), else null.' },
      { key: 'answered', help: 'True when the contact picked up.' },
      { key: 'status', help: 'completed, no_answer, busy, voicemail or failed.' },
      { key: 'outcome', help: 'What the agent recorded (interested, callback and so on).' },
      { key: 'duration', help: 'Seconds connected.' },
      { key: 'transcript', help: 'Turns as {role: agent|caller, text, offsetS, interrupted}; phone numbers masked.' },
      { key: 'transcriptText', help: 'The same turns as "Agent: …" and "Caller: …" lines.' },
      { key: 'transcriptTruncated', help: 'True when only the latest turns of a long call are kept.' },
      { key: 'backgroundResults', help: 'What background tools reported during the call, as {tool, ok, text, told}; absent when none ran.' },
      { key: 'summary', help: 'The call summary, when there is one.' },
      { key: 'hangupBy', help: 'caller, agent, system or operator.' },
      { key: 'endReason', help: 'Why the call ended.' },
      { key: 'error', help: 'The error of a failed call.' },
      { key: 'hasRecording', help: 'True when a recording was stored.' },
    ],
    deprecated: { replacedBy: 'phone_call' },
  },
  'call.last': {
    label: 'Last call',
    category: 'voice',
    description: "Reads the contact's latest call: how it ended, its summary and transcript, and when they asked to be called back. Gives the next call what the last one learned.",
    ports: ['found', 'none'],
    fields: [
      {
        key: 'scope',
        label: 'Which calls',
        kind: 'select',
        default: 'contact',
        options: [
          { value: 'contact', label: 'Any call to this contact' },
          { value: 'run', label: 'Calls of this run only' },
        ],
      },
      { key: 'days', label: 'Within (days)', kind: 'number', default: 30 },
    ],
    outputs: [
      { key: 'callId', help: 'The call.' },
      { key: 'at', help: 'When it was placed (ISO time).' },
      { key: 'answered', help: 'True when the contact picked up.' },
      { key: 'status', help: 'completed, no_answer, busy, voicemail or failed.' },
      { key: 'outcome', help: 'What the agent recorded (interested, callback and so on).' },
      { key: 'summary', help: 'The call summary, when there is one.' },
      { key: 'transcriptText', help: 'The turns as "Agent: …" and "Caller: …" lines; phone numbers masked.' },
      { key: 'callbackAt', help: 'When the lead asked to be called back (ISO time), else null.' },
      { key: 'duration', help: 'Seconds connected.' },
    ],
    deprecated: { replacedBy: 'call_flow' },
  },

  // Phone Call (WORKFLOW_N8N_NODES.md §3): telephony only. The AI Agent attached under it does the talking; one exit, and the
  // status says how the call went. It is a channel step (opt-out gate, per-phone lock), so only the operation that dials lives here.
  phone_call: {
    label: 'Phone Call',
    category: 'voice',
    app: 'Phone',
    icon: 'phone-call',
    description:
      'Telephony only: calls a phone number and waits for the call to end (inside the calling window; DND and attempt limits apply). The AI Agent attached under it does the talking; Speech-to-text and Text-to-speech under it pick the speech engines. One exit: route on {{nodes.<id>.status}} with a Switch. Under an AI Agent as a tool it ends the live call or switches its language.',
    ports: ['out'],
    slots: CALL_SLOTS,
    fields: [
      ...serviceFields({ operations: PHONE_OPERATIONS }),
      { key: 'to', label: 'To (phone)', kind: 'phone', displayOptions: forOps(['place']), help: 'Empty: the number the run is about.' },
      { key: 'timeoutMinutes', label: 'Time limit (minutes)', kind: 'minutes', default: 60, displayOptions: forOps(['place']), help: 'The call is given up on this long after it was placed.' },
      {
        key: 'callbackWorkflowId',
        label: 'When they call back',
        kind: 'workflow',
        displayOptions: forOps(['place']),
        help: 'A workflow that starts with "Called by another workflow" and answers the call. An "Incoming call" workflow can hand a returning caller to it ({{trigger.data.lastCall.callbackWorkflowId}}).',
      },
      ...engineFields('place'),
      ...TOOL_FIELDS,
    ],
    operations: PHONE_OPERATIONS,
    usableAsTool: true,
    toolDescription: 'Controls the call this agent is on.',
    waits: true,
    channel: true,
    outputs: PHONE_OUTPUTS,
  },
})

// Call Flow: the steps around a call that are not the dialling itself. No channel gate and no phone lock, since an inbound
// call and the call under way hold the phone already. (The call-back wait and the call-event wait stay inside it so that
// every old call step has a home that does not depend on the Wait node.)
const CALL_FLOW: NodeSpec = {
  label: 'Call Flow',
  category: 'voice',
  app: 'Phone',
  icon: 'phone-incoming',
  description:
    'The steps around a call: answer an incoming one (the AI Agent attached under it does the talking), read the contact’s last call, wait for what the call raises or for the time to call back, and, under an AI Agent as a tool, raise an event for the workflow while the call goes on.',
  ports: ['out'],
  slots: CALL_SLOTS,
  fields: [
    ...serviceFields({ operations: CALL_FLOW_OPERATIONS }),
    { key: 'callId', label: 'Call', kind: 'text', default: '{{trigger.data.callId}}', displayOptions: forOps(['answer']), help: 'The incoming call. In a workflow another one hands calls to, a {{trigger.data.<input>}} carrying it.' },
    { key: 'timeoutMinutes', label: 'Time limit (minutes)', kind: 'minutes', default: 60, displayOptions: forOps(['answer', 'wait_event']), help: 'Given up on after this long without the call ending (or raising the event).' },
    ...engineFields('answer'),
    {
      key: 'scope',
      label: 'Which calls',
      kind: 'select',
      default: 'contact',
      displayOptions: forOps(['last']),
      options: [
        { value: 'contact', label: 'Any call to this contact' },
        { value: 'run', label: 'Calls of this run only' },
      ],
    },
    { key: 'days', label: 'Within (days)', kind: 'number', default: 30, displayOptions: forOps(['last']) },
    { key: 'name', label: 'Event name', kind: 'text', displayOptions: forOps(['wait_event', 'raise_event']), help: 'Wait: the name the agent raises; empty: any event. Raise: what the agent calls it (letters, numbers and _, starting with a lowercase letter).' },
    { key: 'description', label: 'When to raise it', kind: 'textarea', toolOnly: true, displayOptions: forOps(['raise_event']), help: 'Tells the agent when to raise this event.' },
    { key: 'params', label: 'What the agent fills in', kind: 'args', toolOnly: true, displayOptions: forOps(['raise_event']), help: 'Name → what the agent should put there. The waiting node gets them as data.' },
    { key: 'at', label: 'Call back at', kind: 'text', displayOptions: forOps(['callback']), help: 'An ISO time or expression, e.g. {{nodes.call1.callbackAt}}. Empty or past: the minutes below.' },
    { key: 'minutes', label: 'Otherwise after (minutes)', kind: 'minutes', default: 15, displayOptions: forOps(['callback']) },
    { key: 'maxHours', label: 'At most (hours)', kind: 'number', default: 72, displayOptions: forOps(['callback']), help: 'A time asked for further out waits only this long.' },
    { key: 'callingHoursOnly', label: 'Calling hours only', kind: 'boolean', default: true, displayOptions: forOps(['callback']) },
    ...TOOL_FIELDS,
  ],
  operations: CALL_FLOW_OPERATIONS,
  usableAsTool: true,
  toolDescription: 'Raises an event for the workflow while the call goes on.',
  waits: true,
  outputs: PHONE_OUTPUTS,
}

export const VOICE_NODES: Record<string, NodeSpec> = { ...CONTACT_VOICE_NODES, call_flow: CALL_FLOW }
