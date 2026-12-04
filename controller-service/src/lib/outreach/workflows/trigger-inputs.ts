import type { InputSpec } from '../agent/types'
import type { WorkflowInput } from './inputs'
import { isOwnerEvent } from './node-manifest'

// What a store-event trigger yields per occurrence (agent/store/triggers.ts findTriggerCandidates fills inputs by role
// and type), and the fixed input schema each event gives a workflow (eventInputs).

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

export const isOwnerEventName = (event: string): boolean => isOwnerEvent(event)

const phoneInput: WorkflowInput = { name: 'phone', label: 'Phone', type: 'phone', required: true }
const STORE_EVENT_INPUTS: WorkflowInput[] = [
  phoneInput,
  { name: 'name', label: 'Name', type: 'text' },
  { name: 'order', label: 'Order number', type: 'text' },
  { name: 'checkout', label: 'Checkout key', type: 'text' },
  { name: 'product', label: 'Product id', type: 'text' },
  { name: 'customer', label: 'Customer id', type: 'text' },
]
const OWNER_EVENT_INPUTS: WorkflowInput[] = [
  phoneInput,
  { name: 'owner_name', label: 'Owner name', type: 'text' },
  { name: 'store_name', label: 'Store name', type: 'text' },
  { name: 'store_slug', label: 'Store slug', type: 'text' },
  { name: 'tenant_id', label: 'Store id', type: 'text' },
  { name: 'days_left', label: 'Days left', type: 'number' },
  { name: 'amount', label: 'Amount', type: 'number' },
]

/** The fixed input schema of a trigger.event: plain fields, no store or owner lookups. */
export const eventInputs = (event: string): WorkflowInput[] => (isOwnerEventName(event) ? OWNER_EVENT_INPUTS : STORE_EVENT_INPUTS).map(i => ({ ...i }))

/** Keys of trigger data that name a store entity (resolved to refs for the store tools). */
export const REF_KEYS = ['order', 'checkout', 'product', 'customer'] as const
