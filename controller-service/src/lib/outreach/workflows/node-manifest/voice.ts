import { needContact, type NodeSpec } from './types'

export const VOICE_NODES: Record<string, NodeSpec> = needContact({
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
})
