import type { NodeSpec } from './types'
import { callPorts, VOICE_NODES } from './voice'

// Inbound calls (lib/outreach/inbound-calls.ts). The call node's fields, exits and outputs are call.place's, minus "To" and the call-back link.
const PLACE = VOICE_NODES['call.place']

export const INBOUND_NODES: Record<string, NodeSpec> = {
  'trigger.call': {
    label: 'Incoming call',
    category: 'trigger',
    description:
      'Runs when someone calls your number. A run of that caller that waits for a call takes it first. Answer it with "Answer call" (or hand it to the workflow that should) within a few seconds; otherwise the caller hears that you will call back.',
    ports: ['out'],
    fields: [{ key: 'number', label: 'Number called', kind: 'text', help: 'Only calls to this number (its last 10 digits); empty: any of your numbers.' }],
    trigger: true,
    outputs: [
      { key: 'callId', help: 'The incoming call; give it to "Answer call", or as an input to the workflow that answers it.' },
      { key: 'from', help: 'The caller, masked (the run is about them).' },
      { key: 'to', help: 'The number they called, masked.' },
      { key: 'provider', help: 'twilio or exotel.' },
      { key: 'contact', help: '{ id, known, name, business, language, kind }: known is false for a first-time caller.' },
      { key: 'lastCall', help: 'Our latest workflow call to them in the last 7 days, else null: { callId, at, answered, status, outcome, runId, nodeId, workflowId, workflowName, callbackWorkflowId }.' },
    ],
  },
  'call.answer': {
    label: 'Answer call',
    category: 'voice',
    description: 'Answers an incoming call with the attached Agent and waits for the call to end. The call comes from an "Incoming call" trigger, or from the workflow that handed it over.',
    ports: callPorts,
    slots: { agent: 1 },
    fields: [
      { key: 'callId', label: 'Call', kind: 'text', default: '{{trigger.data.callId}}', help: 'The incoming call. In a workflow another one hands calls to, a {{trigger.data.<input>}} carrying it.' },
      ...PLACE.fields.filter(f => f.key !== 'to' && f.key !== 'callbackWorkflowId'),
    ],
    // Not needsContact: the run is about the caller already (trigger.call, or a handed-over call with subject "same").
    waits: true,
    outputs: PLACE.outputs,
  },
}
