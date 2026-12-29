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
  { value: 'message.failed', label: 'Our message did not arrive' },
  { value: 'custom', label: 'Custom event (by name)' },
]

// What wait.any can listen for: no approval or sub-workflow results, which belong to their own nodes.
const ANY_EVENTS = WAIT_EVENTS.filter(e => e.value !== 'approval.decided' && e.value !== 'workflow.finished')

/** What a Wait set to "on events" can listen for: the same list wait.any had. */
export const WAIT_RESUME_EVENTS = ANY_EVENTS

const DAYS = [
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' },
] as const

const anyPorts = (config: Record<string, unknown>): string[] => {
  const allowed = new Set(ANY_EVENTS.map(e => e.value as string))
  const picked = Array.isArray(config.events) ? (config.events as unknown[]).filter((v): v is string => typeof v === 'string' && allowed.has(v)) : []
  return [...new Set([...picked, 'timeout'])]
}

export const WAIT_NODES: Record<string, NodeSpec> = {
  // Waiting
  'flow.wait': {
    label: 'Wait',
    app: 'Core',
    icon: 'player-pause',
    category: 'wait',
    description: 'Holds the run, then goes on from its one exit. It resumes after a time interval, at a time of day or a date, when business hours open, on a webhook call, or on events (a WhatsApp reply, an incoming call, a site published). What woke it is {{nodes.<id>.resumedBy}}: use a Switch on it to route.',
    ports: ['out'],
    fields: [
      {
        key: 'resume',
        label: 'Resume',
        kind: 'select',
        required: true,
        default: 'interval',
        options: [
          { value: 'interval', label: 'After a time interval' },
          { value: 'time', label: 'At a time of day (IST)' },
          { value: 'date', label: 'At a date and time' },
          { value: 'business_hours', label: 'When business hours open' },
          { value: 'webhook', label: 'On a webhook call' },
          { value: 'events', label: 'On events' },
        ],
      },
      { key: 'amount', label: 'Wait amount', kind: 'number', default: 1, displayOptions: { show: { resume: ['interval'] } } },
      {
        key: 'unit',
        label: 'Wait unit',
        kind: 'select',
        default: 'hours',
        options: [
          { value: 'minutes', label: 'Minutes' },
          { value: 'hours', label: 'Hours' },
          { value: 'days', label: 'Days' },
        ],
        displayOptions: { show: { resume: ['interval'] } },
      },
      { key: 'callingHoursOnly', label: 'Calling hours only', kind: 'boolean', default: false, help: 'Moves the end of the wait into the contact’s calling window.', displayOptions: { show: { resume: ['interval'] } } },
      { key: 'time', label: 'Time of day (IST)', kind: 'text', default: '10:00', help: '24-hour HH:MM, like 09:30. The next time that clock reading comes.', displayOptions: { show: { resume: ['time'] } } },
      { key: 'date', label: 'Date and time', kind: 'datetime', help: '{{vars.when}} works too. A time already past goes straight on.', displayOptions: { show: { resume: ['date'] } } },
      { key: 'days', label: 'Days', kind: 'multiselect', options: DAYS, default: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], displayOptions: { show: { resume: ['business_hours'] } } },
      { key: 'start', label: 'Opens (IST)', kind: 'text', default: '10:00', help: '24-hour HH:MM.', displayOptions: { show: { resume: ['business_hours'] } } },
      { key: 'end', label: 'Closes (IST)', kind: 'text', default: '19:00', help: '24-hour HH:MM, later than the opening time.', displayOptions: { show: { resume: ['business_hours'] } } },
      { key: 'events', label: 'Events', kind: 'multiselect', options: ANY_EVENTS, default: ['whatsapp.reply'], displayOptions: { show: { resume: ['events'] } } },
      { key: 'name', label: 'Custom event name', kind: 'text', help: 'Only if you pick "Custom event": the name an Emit Event node uses.', displayOptions: { show: { resume: ['events'] } } },
      { key: 'timeoutMinutes', label: 'Limit wait time (minutes)', kind: 'minutes', default: 1440, help: '0 waits for ever. On time out the run goes on with resumedBy "timeout".', displayOptions: { show: { resume: ['webhook', 'events'] } } },
    ],
    outputs: [
      { key: 'resumedBy', type: 'string', help: 'What woke the run: timer, webhook, timeout, or the event name (whatsapp.reply, call.incoming, site.published...).' },
      { key: 'resumedAt', type: 'string', help: 'When it went on (ISO time).' },
      { key: 'until', type: 'string', help: 'While waiting on a timer: when it ends.' },
      { key: 'resumeUrl', type: 'string', help: 'While waiting for a webhook: the URL to call.' },
      { key: 'token', type: 'string', help: 'While waiting for a webhook: the random token in that URL.' },
      { key: '<field>', type: 'any', help: 'The event or webhook data, key by key (text and messageId for a reply; body and headers for a webhook).' },
    ],
    waits: true,
  },
  'wait.reply': {
    deprecated: { replacedBy: 'whatsapp' },
    label: 'Wait for WhatsApp reply',
    category: 'wait',
    description: 'Parks the run until the contact replies on WhatsApp, or the time runs out.',
    ports: ['reply', 'timeout'],
    outputs: [
      { key: 'text', type: 'string', help: 'The reply text.' },
      { key: 'messageId', type: 'string', help: 'The provider message id.' },
      { key: 'hasMedia', type: 'boolean', help: 'True when it carried media.' },
      { key: 'media', type: 'array', help: 'The files they sent, each with kind (image, video, audio, voice, document or sticker), mime, url (our copy, for the team), name, caption and size.' },
      { key: 'mediaUrl', type: 'string', help: 'The link to the first file, kept for the team; empty without media.' },
      { key: 'mediaKind', type: 'string', help: 'The kind of the first file: image, video, audio, voice, document or sticker.' },
      { key: 'location', type: 'object', help: 'A place they shared: lat, lng, name and address.' },
      { key: 'contacts', type: 'array', help: 'Contact cards they shared: name and phones.' },
      { key: 'timedOut', type: 'boolean', help: 'True on the timeout exit.' },
    ],
    fields: [{ key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 }],
    waits: true,

    needsContact: true,
  },
  'wait.event': {
    deprecated: { replacedBy: 'flow.wait' },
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
    deprecated: { replacedBy: 'flow.wait' },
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
    deprecated: { replacedBy: 'flow.wait' },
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
