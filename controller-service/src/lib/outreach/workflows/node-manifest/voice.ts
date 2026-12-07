import { needContact, type NodeSpec } from './types'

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

export const VOICE_NODES: Record<string, NodeSpec> = needContact({
  // Voice
  'call.place': {
    label: 'Phone call',
    category: 'voice',
    description: 'Calls a phone number and waits for the call to end. Attach an Agent under it to run the conversation (inside the calling window; DND and attempt limits apply).',
    ports: callPorts,
    slots: { agent: 1 },
    fields: [
      { key: 'to', label: 'To (phone)', kind: 'phone', help: 'Empty: the number the run is about.' },
      { key: 'skillId', label: 'Agent', kind: 'skill', help: 'Used when no Agent is attached under the call; an attached Agent wins.' },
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
      { key: 'context', label: 'What the agent knows', kind: 'args', fillFromInputs: true, help: 'Name → value or expression. Empty: every workflow input.' },
      { key: 'language', label: 'Language', kind: 'text', help: 'e.g. {{input.language}}; empty: the agent decides.' },
      { key: 'instruction', label: 'Instruction', kind: 'textarea', help: "Added to the agent's prompt for this call." },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: 'Values for the agent\'s declared inputs.' },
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
      { key: 'summary', help: 'The call summary, when there is one.' },
      { key: 'hangupBy', help: 'caller, agent, system or operator.' },
      { key: 'endReason', help: 'Why the call ended.' },
      { key: 'error', help: 'The error of a failed call.' },
      { key: 'hasRecording', help: 'True when a recording was stored.' },
    ],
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
  },
})
