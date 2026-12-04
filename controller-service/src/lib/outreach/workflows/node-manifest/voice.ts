import { needContact, type NodeSpec } from './types'

export const VOICE_NODES: Record<string, NodeSpec> = needContact({
  // Voice
  'call.place': {
    label: 'Phone call',
    category: 'voice',
    description: 'Calls a phone number with an AI agent and passes it what you know (inside the calling window; DND and attempt limits apply), then waits for the call to end.',
    ports: ['answered', 'no_answer', 'failed'],
    fields: [
      { key: 'to', label: 'To (phone)', kind: 'phone', help: 'Empty: the number the run is about.' },
      { key: 'skillId', label: 'Agent', kind: 'skill', required: true },
      { key: 'context', label: 'What the agent knows', kind: 'args', fillFromInputs: true, help: 'Name → value or expression. Empty: every workflow input.' },
      { key: 'language', label: 'Language', kind: 'text', help: 'e.g. {{input.language}}; empty: the agent decides.' },
      { key: 'instruction', label: 'Instruction', kind: 'textarea', help: "Added to the agent's prompt for this call." },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: 'Values for the agent\'s declared inputs.' },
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
})
