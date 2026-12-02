import type { InputSpec } from '../agent/types'
import { isOwnerEvent } from './node-manifest'

// What a store-event trigger yields per occurrence (agent/store/triggers.ts findTriggerCandidates fills inputs by role
// and type). Workflows have no agent file declaring inputs, so this is the declaration: it also names the fields a
// test run must carry (runs.ts requiredRunInputs).

const spec = (type: InputSpec['type'], role: InputSpec['role'] = null, required = false): InputSpec => ({ type, required, role, description: null, enum: null })

export const EVENT_INPUTS: Record<string, InputSpec> = {
  phone: spec('phone', 'contact', true),
  first_name: spec('text', 'name'),
  order: spec('order_ref'),
  checkout: spec('checkout_ref'),
  product: spec('product_ref'),
  customer: spec('customer_ref'),
  total: spec('money'),
  delivered_at: spec('datetime'),
  placed_at: spec('datetime'),
}

/** The trigger.event select values: some are an event of the poll with a filter. */
export const EVENT_POLL: Record<string, { event: 'order.delivered' | 'order.placed' | 'checkout.abandoned' | 'payment.failed' | 'review.missing'; when: Record<string, string | number | boolean> }> = {
  'order.delivered': { event: 'order.delivered', when: {} },
  'order.placed_cod': { event: 'order.placed', when: { payment_method: 'cod' } },
  'checkout.abandoned': { event: 'checkout.abandoned', when: {} },
  'payment.failed': { event: 'payment.failed', when: {} },
  'review.missing': { event: 'review.missing', when: {} },
}

/** The fields (keys of EVENT_INPUTS) each event yields, apart from the phone; the first is the main reference. */
export const EVENT_FIELDS: Record<string, { key: string; label: string }[]> = {
  order: [
    { key: 'order', label: 'Order number' },
    { key: 'first_name', label: 'First name' },
    { key: 'customer', label: 'Customer id' },
    { key: 'product', label: 'Product id' },
    { key: 'total', label: 'Order total' },
    { key: 'placed_at', label: 'Order placed at' },
    { key: 'delivered_at', label: 'Delivered at' },
  ],
  checkout: [
    { key: 'checkout', label: 'Checkout key' },
    { key: 'first_name', label: 'First name' },
    { key: 'customer', label: 'Customer id' },
    { key: 'product', label: 'Product id' },
    { key: 'total', label: 'Cart total' },
  ],
}

/**
 * A store-owner subject is a store and its owner (a row in an execution, the same pair a poll finds): the owner is
 * optional because it defaults to the store's first owner. What an event measured (days left, balance) rides along in
 * the trigger data for the agent but is not asked for in a test.
 */
const OWNER_FIELDS: { key: string; label: string; required?: boolean }[] = [
  { key: 'tenant', label: 'Store (name or id)', required: true },
  { key: 'owner', label: "Owner's email or phone (default: the store's first owner)" },
]

export const ownerSubjectFields = (): typeof OWNER_FIELDS => OWNER_FIELDS

export const isOwnerEventName = (event: string): boolean => isOwnerEvent(event)

export const eventFamily = (event: string): 'order' | 'checkout' | 'owner' => (isOwnerEventName(event) ? 'owner' : event === 'checkout.abandoned' ? 'checkout' : 'order')

/** The trigger fields a test run of this event carries (the grid in the test form and in an execution). `required` marks the ones a run cannot do without. */
export function eventFieldList(event: string): { key: string; label: string; required?: boolean }[] {
  return eventFamily(event) === 'owner' ? OWNER_FIELDS : EVENT_FIELDS[eventFamily(event)].map((f, i) => ({ ...f, required: i === 0 }))
}

/** Keys of trigger data that name a store entity (resolved to refs for the store tools). */
export const REF_KEYS = ['order', 'checkout', 'product', 'customer'] as const
