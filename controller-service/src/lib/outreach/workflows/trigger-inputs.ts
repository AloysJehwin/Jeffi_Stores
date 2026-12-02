import type { InputSpec } from '../agent/types'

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

export const eventFamily = (event: string): 'order' | 'checkout' => (event === 'checkout.abandoned' ? 'checkout' : 'order')

/** Keys of trigger data that name a store entity (resolved to refs for the store tools). */
export const REF_KEYS = ['order', 'checkout', 'product', 'customer'] as const
