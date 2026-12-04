import type { NodeSpec } from './types'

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

const WEBHOOK_RESPONSE_MODES = [
  { value: 'immediately', label: 'Immediately (with the run id)' },
  { value: 'when_finished', label: 'When the run finishes or responds' },
] as const
const SCHEDULE_MODE_OPTIONS = [
  { value: 'interval', label: 'Every N minutes or hours' },
  { value: 'daily', label: 'Daily at a time' },
  { value: 'weekly', label: 'Weekly at a time' },
  { value: 'cron', label: 'Cron expression' },
] as const
const WEEKDAY_OPTIONS = [
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' },
] as const
const MESSAGE_MATCH_OPTIONS = [
  { value: 'any', label: 'Any message' },
  { value: 'contains', label: 'Contains a keyword' },
  { value: 'starts_with', label: 'Starts with a keyword' },
  { value: 'regex', label: 'Matches a pattern' },
] as const

export const TRIGGER_NODES: Record<string, NodeSpec> = {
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
    description: 'Runs when your system (n8n, Zapier, a form) POSTs JSON to the workflow URL with its secret. The whole body is {{trigger.data}}; a phone number in it (the path below) makes the run about that contact, else the run has no contact.',
    ports: ['out'],
    fields: [
      { key: 'phonePath', label: 'Phone in the body', kind: 'text', help: 'Where the phone is in the body, e.g. customer.phone. Empty: the older shape { phone, name?, businessName?, data? } (data is {{trigger.data}}), or no contact when the body has no phone.' },
      { key: 'responseMode', label: 'Answer the caller', kind: 'select', options: WEBHOOK_RESPONSE_MODES, default: 'immediately', help: '"When finished" waits up to 25 s for the run to end or reach a Respond to webhook step, then answers 202 with the run id.' },
      { key: 'secretName', label: 'Signature secret', kind: 'text', help: 'Optional: the name of a platform secret (WORKFLOW_SECRET_<NAME>). The caller signs the raw body with HMAC-SHA256 and sends the hex in the signature header.' },
      { key: 'signatureHeader', label: 'Signature header', kind: 'text', help: 'Default x-signature; a sha256= prefix is accepted.' },
    ],
    trigger: true,
  },
  'trigger.schedule': {
    label: 'Schedule',
    category: 'trigger',
    description: 'Runs on the clock: every few minutes or hours, daily or weekly at a time, or by a cron expression. The run has no contact. After downtime it runs once, not once per missed slot.',
    ports: ['out'],
    fields: [
      { key: 'mode', label: 'Repeat', kind: 'select', required: true, options: SCHEDULE_MODE_OPTIONS, default: 'daily' },
      { key: 'every', label: 'Every', kind: 'number', help: 'Interval only: how many minutes or hours.' },
      { key: 'unit', label: 'Unit', kind: 'select', options: [{ value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }], default: 'minutes', help: 'Interval only.' },
      { key: 'time', label: 'At (HH:MM)', kind: 'text', default: '09:00', help: 'Daily and weekly: the time of day in the time zone below.' },
      { key: 'days', label: 'On', kind: 'multiselect', options: WEEKDAY_OPTIONS, help: 'Weekly only.' },
      { key: 'cron', label: 'Cron expression', kind: 'text', help: 'Cron only: minute hour day-of-month month day-of-week, e.g. 30 9 * * 1-5.' },
      { key: 'tz', label: 'Time zone', kind: 'text', default: 'Asia/Kolkata', help: 'An IANA zone; India time by default.' },
    ],
    trigger: true,
    needsContact: false,
    outputs: [
      { key: 'scheduledFor', help: 'The time it was due (ISO).' },
      { key: 'firedAt', help: 'When the worker started it (ISO).' },
      { key: 'timezone', help: 'The schedule\'s time zone.' },
    ],
  },
  'trigger.message': {
    label: 'Message received',
    category: 'trigger',
    description: 'Runs when a contact sends a WhatsApp message, with an optional keyword or pattern. A run of that contact that is waiting for the reply takes it first; this starts only when none does.',
    ports: ['out'],
    fields: [
      { key: 'match', label: 'Message', kind: 'select', options: MESSAGE_MATCH_OPTIONS, default: 'any' },
      { key: 'pattern', label: 'Keyword or pattern', kind: 'text', help: 'Contains / starts with: words separated by commas, any one matches, case ignored. Regex: a regular expression.' },
    ],
    trigger: true,
    outputs: [
      { key: 'text', help: 'The message text.' },
      { key: 'messageId', help: 'The provider message id.' },
      { key: 'hasMedia', help: 'True when it carried media.' },
      { key: 'buttonId', help: 'The button the contact pressed, if any.' },
    ],
  },
}
