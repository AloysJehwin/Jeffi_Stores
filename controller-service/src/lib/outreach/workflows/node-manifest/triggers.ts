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
    description: 'Runs when your system (n8n, Zapier, a form) POSTs a phone number to the workflow URL with its secret.',
    ports: ['out'],
    fields: [],
    trigger: true,
  },
}
