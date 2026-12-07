import type { WorkflowEventKind } from '../types'
import type { NodeSpec } from './types'

const WAIT_EVENTS: readonly { value: WorkflowEventKind; label: string }[] = [
  { value: 'whatsapp.reply', label: 'WhatsApp reply' },
  { value: 'call.ended', label: 'Call ended' },
  { value: 'call.incoming', label: 'They call in' },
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

const anyPorts = (config: Record<string, unknown>): string[] => {
  const allowed = new Set(ANY_EVENTS.map(e => e.value as string))
  const picked = Array.isArray(config.events) ? (config.events as unknown[]).filter((v): v is string => typeof v === 'string' && allowed.has(v)) : []
  return [...new Set([...picked, 'timeout'])]
}

export const WAIT_NODES: Record<string, NodeSpec> = {
  // Waiting
  'wait.reply': {
    label: 'Wait for WhatsApp reply',
    category: 'wait',
    description: 'Parks the run until the contact replies on WhatsApp, or the time runs out.',
    ports: ['reply', 'timeout'],
    outputs: [
      { key: 'text', type: 'string', help: 'The reply text.' },
      { key: 'messageId', type: 'string', help: 'The provider message id.' },
      { key: 'hasMedia', type: 'boolean', help: 'True when it carried media.' },
      { key: 'timedOut', type: 'boolean', help: 'True on the timeout exit.' },
    ],
    fields: [{ key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 }],
    waits: true,

    needsContact: true,
  },
  'wait.event': {
    label: 'Wait for event',
    category: 'wait',
    description: 'Parks the run until an event for this contact arrives, or the time runs out.',
    ports: ['event', 'timeout'],
    outputs: [
      { key: '<field>', type: 'any', help: 'The event data, key by key.' },
      { key: 'timedOut', type: 'boolean', help: 'True on the timeout exit.' },
    ],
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
  'call.callback': {
    label: 'Wait for call-back time',
    category: 'wait',
    description: 'Waits until the time the lead asked to be called back, else a set number of minutes. With "calling hours only" it lands inside the calling window. Put it before the next call.',
    ports: ['out'],
    outputs: [{ key: 'until', type: 'string', help: 'When the run went on (ISO time).' }],
    fields: [
      { key: 'at', label: 'Call back at', kind: 'text', help: 'An ISO time or expression, e.g. {{nodes.call1.callbackAt}}. Empty or past: the minutes below.' },
      { key: 'minutes', label: 'Otherwise after (minutes)', kind: 'minutes', required: true, default: 15 },
      { key: 'maxHours', label: 'At most (hours)', kind: 'number', default: 72, help: 'A time asked for further out waits only this long.' },
      { key: 'callingHoursOnly', label: 'Calling hours only', kind: 'boolean', default: true },
    ],
    waits: true,
    needsContact: true,
  },
  'wait.call_event': {
    label: 'When the call raises an event',
    category: 'wait',
    description: 'Waits until the call of this run raises the named event (a "Raise a call event" tool under its agent), so the steps after it run while the call goes on. Put it beside the call under a "Do at once" step.',
    ports: ['event', 'ended', 'timeout'],
    outputs: [
      { key: 'name', type: 'string', help: 'The event name.' },
      { key: 'data', type: 'object', help: 'What the agent filled in.' },
      { key: 'callId', type: 'string', help: 'The call that raised it, or that ended.' },
      { key: 'timedOut', type: 'boolean', help: 'True on the timeout exit.' },
    ],
    fields: [
      { key: 'name', label: 'Event name', kind: 'text', help: 'The name on the "Raise a call event" tool. Empty: any event.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 60 },
    ],
    waits: true,
    needsContact: true,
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
}
